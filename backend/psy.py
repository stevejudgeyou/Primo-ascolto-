"""Step 8: area per gli psicologi.

- Registrazione e accesso con email e password (cifrata con scrypt, libreria standard di Python).
- Il profilo resta "in verifica" (albo_verified=False) e non viene proposto a nessuno
  finché Stefano non controlla l'Albo e lo approva con admin_psy.py.
- Lo psicologo può modificare il profilo o metterlo in pausa. Se cambia i dati dell'Albo, torna in verifica.
"""
import asyncio
import base64
import hashlib
import hmac
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Annotated, List, Literal, Optional

import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from analysis import THEMES

PSY_TOKEN_DAYS = 7
MAX_FAILED_LOGINS = 5
LOCK_MINUTES = 15
MIN_PASSWORD = 10

# Gli Ordini regionali degli Psicologi (Trento e Bolzano sono separati)
ALBO_REGIONS = [
    "Abruzzo", "Basilicata", "Bolzano", "Calabria", "Campania", "Emilia-Romagna", "Friuli Venezia Giulia",
    "Lazio", "Liguria", "Lombardia", "Marche", "Molise", "Piemonte", "Puglia", "Sardegna", "Sicilia",
    "Toscana", "Trento", "Umbria", "Valle d'Aosta", "Veneto",
]
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


# ---------- password ----------
SCRYPT = dict(n=2**14, r=8, p=1, dklen=32)


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, maxmem=64 * 1024 * 1024, **SCRYPT)


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(_scrypt(password, salt)).decode()


def check_password(password: str, stored: str) -> bool:
    try:
        _, salt_b64, hash_b64 = stored.split("$")
        return hmac.compare_digest(_scrypt(password, base64.b64decode(salt_b64)), base64.b64decode(hash_b64))
    except Exception:
        return False


_DUMMY_HASH = hash_password("password-che-non-esiste")


# ---------- schemi ----------
class ProfileFields(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    gender: Literal["donna", "uomo"]
    albo_number: str = Field(min_length=1, max_length=20)
    albo_region: str
    themes: List[str] = Field(min_length=1, max_length=10)
    modes: List[Literal["online", "di persona"]] = Field(min_length=1, max_length=2)
    city: Optional[str] = Field(default=None, max_length=60)
    fee_eur: int = Field(ge=0, le=1000)
    bio: str = Field(default="", max_length=600)


class RegisterIn(ProfileFields):
    email: str = Field(max_length=120)
    password: str = Field(min_length=MIN_PASSWORD, max_length=200)
    privacy_accepted: bool


class LoginIn(BaseModel):
    email: str = Field(max_length=120)
    password: str = Field(max_length=200)


class ProfileUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    gender: Optional[Literal["donna", "uomo"]] = None
    albo_number: Optional[str] = Field(default=None, min_length=1, max_length=20)
    albo_region: Optional[str] = None
    themes: Optional[List[str]] = Field(default=None, min_length=1, max_length=10)
    modes: Optional[List[Literal["online", "di persona"]]] = Field(default=None, min_length=1, max_length=2)
    city: Optional[str] = Field(default=None, max_length=60)
    fee_eur: Optional[int] = Field(default=None, ge=0, le=1000)
    bio: Optional[str] = Field(default=None, max_length=600)
    active: Optional[bool] = None


class PasswordIn(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(min_length=MIN_PASSWORD, max_length=200)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def norm_email(e: str) -> str:
    return e.strip().lower()


def clean_profile(d: dict) -> dict:
    """Controlla e normalizza i campi del profilo (sul profilo completo, dopo le modifiche)."""
    d = dict(d)
    d["name"] = " ".join(d["name"].split())
    d["albo_number"] = d["albo_number"].strip().upper()
    if not re.fullmatch(r"[A-Z0-9/\-]{1,20}", d["albo_number"]):
        raise HTTPException(400, "Numero di iscrizione all'Albo non valido")
    if d["albo_region"] not in ALBO_REGIONS:
        raise HTTPException(400, "Ordine regionale non valido")
    themes = []
    for t in d["themes"]:
        t = t.strip().lower()
        if t not in THEMES:
            raise HTTPException(400, f"Tema sconosciuto: {t}")
        if t not in themes:
            themes.append(t)
    d["themes"] = themes
    d["modes"] = sorted(set(d["modes"]), key=["online", "di persona"].index)
    city = " ".join((d.get("city") or "").split()) or None
    if "di persona" in d["modes"] and not city:
        raise HTTPException(400, "Indica la città in cui ricevi di persona")
    d["city"] = city if "di persona" in d["modes"] else None
    d["bio"] = (d.get("bio") or "").strip()
    return d


def psy_public(doc: dict) -> dict:
    return {
        "id": str(doc["_id"]),
        "email": doc.get("email"),
        "name": doc["name"],
        "gender": doc["gender"],
        "albo_number": doc.get("albo_number"),
        "albo_region": doc.get("albo_region"),
        "themes": doc["themes"],
        "modes": doc["modes"],
        "city": doc.get("city"),
        "fee_eur": doc["fee_eur"],
        "bio": doc.get("bio", ""),
        "albo_verified": doc.get("albo_verified", False),
        "active": doc.get("active", True),
        "created_at": doc.get("created_at"),
    }


def build_router(db, jwt_secret: str, jwt_alg: str) -> APIRouter:
    router = APIRouter(prefix="/psy")
    bearer = HTTPBearer(auto_error=False)

    def token_for(psy_id: str) -> str:
        now = datetime.now(timezone.utc)
        return jwt.encode(
            {"sub": psy_id, "role": "psy", "iat": now, "exp": now + timedelta(days=PSY_TOKEN_DAYS)},
            jwt_secret,
            algorithm=jwt_alg,
        )

    async def current_psy(creds: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)]) -> dict:
        if not creds:
            raise HTTPException(401, "Accesso richiesto")
        try:
            payload = jwt.decode(creds.credentials, jwt_secret, algorithms=[jwt_alg])
            if payload.get("role") != "psy":
                raise ValueError
            doc = await db.psychologists.find_one({"_id": ObjectId(payload["sub"]), "demo": False})
        except Exception:
            doc = None
        if not doc:
            raise HTTPException(401, "Accesso non valido: entra di nuovo")
        return doc

    @router.get("/options")
    async def options():
        return {"themes": THEMES, "regions": ALBO_REGIONS, "min_password": MIN_PASSWORD}

    @router.post("/register", status_code=201)
    async def register(data: RegisterIn):
        email = norm_email(data.email)
        if not EMAIL_RE.match(email):
            raise HTTPException(400, "Email non valida")
        if not data.privacy_accepted:
            raise HTTPException(400, "Devi accettare l'informativa privacy")
        profile = clean_profile(data.model_dump(exclude={"email", "password", "privacy_accepted"}))
        doc = {
            **profile,
            "email": email,
            "password_hash": await asyncio.to_thread(hash_password, data.password),
            "albo_verified": False,
            "verified_at": None,
            "active": True,
            "demo": False,
            "privacy_accepted_at": now_iso(),
            "created_at": now_iso(),
            "failed_logins": 0,
            "locked_until": None,
        }
        try:
            res = await db.psychologists.insert_one(doc)
        except DuplicateKeyError:
            raise HTTPException(409, "Esiste già un account con questa email")
        doc["_id"] = res.inserted_id
        return {"token": token_for(str(res.inserted_id)), "psychologist": psy_public(doc)}

    @router.post("/login")
    async def login(data: LoginIn):
        email = norm_email(data.email)
        doc = await db.psychologists.find_one({"email": email, "demo": False})
        wrong = HTTPException(401, "Email o password non corretti")
        if not doc:
            await asyncio.to_thread(check_password, data.password, _DUMMY_HASH)  # stessi tempi di risposta
            raise wrong
        locked = doc.get("locked_until")
        if locked and datetime.fromisoformat(locked) > datetime.now(timezone.utc):
            raise HTTPException(429, f"Troppi tentativi. Riprova tra {LOCK_MINUTES} minuti.")
        if not await asyncio.to_thread(check_password, data.password, doc["password_hash"]):
            failed = doc.get("failed_logins", 0) + 1
            update = {"failed_logins": failed}
            if failed >= MAX_FAILED_LOGINS:
                update = {"failed_logins": 0, "locked_until": (datetime.now(timezone.utc) + timedelta(minutes=LOCK_MINUTES)).isoformat()}
            await db.psychologists.update_one({"_id": doc["_id"]}, {"$set": update})
            raise wrong
        await db.psychologists.update_one({"_id": doc["_id"]}, {"$set": {"failed_logins": 0, "locked_until": None}})
        return {"token": token_for(str(doc["_id"])), "psychologist": psy_public(doc)}

    @router.get("/me")
    async def me(psy: Annotated[dict, Depends(current_psy)]):
        return psy_public(psy)

    @router.patch("/me")
    async def update_me(data: ProfileUpdate, psy: Annotated[dict, Depends(current_psy)]):
        changes = data.model_dump(exclude_unset=True)
        active = changes.pop("active", None)
        if "city" in data.model_fields_set and data.city is None:
            changes["city"] = None
        merged = {k: psy.get(k) for k in ProfileFields.model_fields} | changes
        profile = clean_profile(merged)
        update = {**profile}
        if active is not None:
            update["active"] = active
        # Cambiare i dati dell'Albo richiede una nuova verifica
        if (profile["albo_number"], profile["albo_region"]) != (psy.get("albo_number"), psy.get("albo_region")):
            update["albo_verified"] = False
            update["verified_at"] = None
        update["updated_at"] = now_iso()
        await db.psychologists.update_one({"_id": psy["_id"]}, {"$set": update})
        return psy_public({**psy, **update})

    @router.post("/me/password")
    async def change_password(data: PasswordIn, psy: Annotated[dict, Depends(current_psy)]):
        if not await asyncio.to_thread(check_password, data.current, psy["password_hash"]):
            raise HTTPException(400, "La password attuale non è corretta")
        new_hash = await asyncio.to_thread(hash_password, data.new)
        await db.psychologists.update_one({"_id": psy["_id"]}, {"$set": {"password_hash": new_hash}})
        return {"ok": True}

    return router
