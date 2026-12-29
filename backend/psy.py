"""Step 8: area per gli psicologi.

- Registrazione e accesso con email e password (cifrata con scrypt, libreria standard di Python).
- Il profilo resta "in verifica" (albo_verified=False) e non viene proposto a nessuno
  finché Stefano non controlla l'Albo e lo approva con admin_psy.py.
- Lo psicologo può modificare il profilo o metterlo in pausa. Se cambia il nome
  o i dati dell'Albo, torna in verifica.

Step 9: le richieste. Lo psicologo verificato vede solo i racconti di chi l'ha scelto, finché la richiesta
è in attesa o accettata: il racconto riletto (senza le parti tolte) e la sintesi dell'IA con le citazioni.
Accetta o rifiuta entro 48 ore; poi la persona può scegliere un'altra opzione.

Password dimenticata: un link via email (Brevo, vedi mailer.py) valido 1 ora e usabile una volta sola.
La risposta è sempre la stessa, così nessuno può scoprire quali email sono registrate.
Dopo il cambio, gli accessi aperti prima smettono di valere.
"""
import asyncio
import base64
import hashlib
import hmac
import logging
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated, List, Literal, Optional

import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from analysis import THEMES
from datacrypt import seal, unseal
from hours import MAX_BANDS, Band, label as hours_label, merged
from models import same_name
from mailer import EmailError, send_email
from push import notify_later, remove_token, save_token, valid_token
from ratelimit import per_ip
from retention import delete_psychologist
from booking import summary as booking_summary
from story import Session, is_priority, request_status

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


# ---------- blocco dopo troppe password sbagliate (psicologi e pannello) ----------
async def lock_login(accounts, doc: dict) -> None:
    until = (datetime.now(timezone.utc) + timedelta(minutes=LOCK_MINUTES)).isoformat()
    # Il filtro evita di accorciare un blocco messo nel frattempo (es. per troppi codici sbagliati)
    await accounts.update_one(
        {"_id": doc["_id"], "locked_until": doc.get("locked_until")}, {"$set": {"failed_logins": 0, "locked_until": until}}
    )


async def count_login(accounts, doc: dict) -> bool:
    """Conta il tentativo PRIMA di controllare la password: tante richieste insieme non aggirano il limite.

    True = è l'ultimo tentativo: se la password è sbagliata l'account si blocca."""
    after = await accounts.find_one_and_update(
        {"_id": doc["_id"], "locked_until": doc.get("locked_until")}, {"$inc": {"failed_logins": 1}}, return_document=True
    )
    if not after or after["failed_logins"] > MAX_FAILED_LOGINS:
        if after:
            await lock_login(accounts, doc)
        raise HTTPException(429, f"Troppi tentativi. Riprova tra {LOCK_MINUTES} minuti.")
    return after["failed_logins"] == MAX_FAILED_LOGINS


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
    hours: List[Band] = Field(default_factory=list, max_length=MAX_BANDS)  # quando di solito ha posto (facoltativo)
    bio: str = Field(default="", max_length=600)
    psychotherapist: bool = False  # lo dichiara lo psicologo; le persone lo vedono solo dopo il controllo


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
    hours: Optional[List[Band]] = Field(default=None, max_length=MAX_BANDS)
    bio: Optional[str] = Field(default=None, max_length=600)
    psychotherapist: Optional[bool] = None
    active: Optional[bool] = None


class ForgotIn(BaseModel):
    email: str = Field(max_length=120)


class ResetIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new: str = Field(min_length=MIN_PASSWORD, max_length=200)


RESET_MINUTES = 60
RESET_COOLDOWN_SECONDS = 120


class PushTokenIn(BaseModel):
    token: str = Field(min_length=1, max_length=200)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class DeclineIn(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=300)


class DeletePsyIn(BaseModel):
    password: str = Field(max_length=200)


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
    d["hours"] = [b.model_dump() for b in merged([Band(**b) for b in d.get("hours") or []])]
    d["bio"] = (d.get("bio") or "").strip()
    d["psychotherapist"] = bool(d.get("psychotherapist"))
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
        "hours": doc.get("hours") or [],
        "bio": doc.get("bio", ""),
        "psychotherapist": doc.get("psychotherapist", False),
        "psychotherapist_verified": doc.get("psychotherapist_verified", False),
        "albo_verified": doc.get("albo_verified", False),
        "active": doc.get("active", True),
        "created_at": doc.get("created_at"),
    }


def psy_auth(db, jwt_secret: str, jwt_alg: str):
    """La dipendenza che riconosce lo psicologo dal suo token (usata anche dalla chat)."""
    bearer = HTTPBearer(auto_error=False)

    async def current_psy(creds: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)]) -> dict:
        if not creds:
            raise HTTPException(401, "Accesso richiesto")
        try:
            payload = jwt.decode(creds.credentials, jwt_secret, algorithms=[jwt_alg])
            if payload.get("role") != "psy":
                raise ValueError
            psy_id = ObjectId(payload["sub"])
        except Exception:
            raise HTTPException(401, "Accesso non valido: entra di nuovo") from None
        # Fuori dal try: se il database non risponde è un errore 500, non un 401 che fa rifare l'accesso
        doc = await db.psychologists.find_one({"_id": psy_id, "demo": False})
        # Dopo "Password dimenticata" valgono solo gli accessi fatti dopo il cambio
        if not doc or payload.get("pv", 0) != doc.get("password_version", 0):
            raise HTTPException(401, "Accesso non valido: entra di nuovo")
        return doc

    return current_psy


def build_router(db, jwt_secret: str, jwt_alg: str) -> APIRouter:
    router = APIRouter(prefix="/psy")

    def token_for(psy_id: str, version: int = 0) -> str:
        now = datetime.now(timezone.utc)
        return jwt.encode(
            {"sub": psy_id, "role": "psy", "pv": version, "iat": now, "exp": now + timedelta(days=PSY_TOKEN_DAYS)},
            jwt_secret,
            algorithm=jwt_alg,
        )

    current_psy = psy_auth(db, jwt_secret, jwt_alg)

    @router.get("/options")
    async def options():
        return {"themes": THEMES, "regions": ALBO_REGIONS, "min_password": MIN_PASSWORD}

    @router.post("/register", status_code=201, dependencies=[Depends(per_ip("psy-register"))])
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
            "psychotherapist_verified": False,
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

    @router.post("/login", dependencies=[Depends(per_ip("psy-login"))])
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
        last_try = await count_login(db.psychologists, doc)
        if not await asyncio.to_thread(check_password, data.password, doc["password_hash"]):
            if last_try:
                await lock_login(db.psychologists, doc)
            raise wrong
        await db.psychologists.update_one({"_id": doc["_id"]}, {"$set": {"failed_logins": 0, "locked_until": None}})
        return {"token": token_for(str(doc["_id"]), doc.get("password_version", 0)), "psychologist": psy_public(doc)}

    @router.post("/password/forgot", dependencies=[Depends(per_ip("psy-forgot"))])
    async def forgot(data: ForgotIn):
        ok = {"ok": True, "message": "Se l'email è registrata, ti abbiamo inviato un link per scegliere una nuova password."}
        doc = await db.psychologists.find_one({"email": norm_email(data.email), "demo": False})
        if not doc:
            return ok
        now = datetime.now(timezone.utc)
        last = (doc.get("reset") or {}).get("requested_at")
        if last and (now - datetime.fromisoformat(last)).total_seconds() < RESET_COOLDOWN_SECONDS:
            return ok  # niente raffiche di email
        token = secrets.token_urlsafe(32)
        await db.psychologists.update_one(
            {"_id": doc["_id"]},
            {"$set": {"reset": {
                "hash": token_hash(token),
                "requested_at": now.isoformat(),
                "expires_at": (now + timedelta(minutes=RESET_MINUTES)).isoformat(),
            }}},
        )
        link = f"{os.environ.get('APP_URL', 'http://localhost:8081').rstrip('/')}/psy/reset?token={token}"
        text = (
            f"Ciao {doc['name']},\n\n"
            "hai chiesto di scegliere una nuova password per AscoltaMente. Apri questo link entro un'ora:\n\n"
            f"{link}\n\n"
            "Se non hai chiesto tu il cambio, ignora questa email: la tua password resta quella di prima.\n\nAscoltaMente"
        )
        try:
            await send_email(db, doc["email"], "AscoltaMente: nuova password", text)
        except EmailError as exc:
            logging.getLogger(__name__).error("Email di recupero non inviata: %s", exc)
            raise HTTPException(503, "Non siamo riusciti a inviare l'email. Riprova tra qualche minuto.")
        return ok

    @router.post("/password/reset", dependencies=[Depends(per_ip("psy-reset"))])
    async def reset(data: ResetIn):
        now = datetime.now(timezone.utc)
        doc = await db.psychologists.find_one({"reset.hash": token_hash(data.token), "demo": False})
        if not doc or datetime.fromisoformat(doc["reset"]["expires_at"]) <= now:
            raise HTTPException(400, "Il link non è valido o è scaduto. Chiedine uno nuovo.")
        new_hash = await asyncio.to_thread(hash_password, data.new)
        res = await db.psychologists.update_one(
            {"_id": doc["_id"], "reset.hash": doc["reset"]["hash"]},
            {"$set": {"password_hash": new_hash, "reset": None, "failed_logins": 0, "locked_until": None,
                      "password_reset_at": now.isoformat()},
             "$inc": {"password_version": 1}},
        )
        if res.modified_count != 1:
            raise HTTPException(400, "Il link non è valido o è scaduto. Chiedine uno nuovo.")
        return {"ok": True}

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
        # La verifica vale per quella persona e quell'iscrizione: se cambia il nome o l'Albo si ricontrolla
        same_albo = (profile["albo_number"], profile["albo_region"]) == (psy.get("albo_number"), psy.get("albo_region"))
        if not same_albo or not same_name(profile["name"], psy["name"]):
            if psy.get("albo_verified"):
                # Chi ricontrolla deve vedere che cosa è cambiato
                update["verified_as"] = {k: psy.get(k) for k in ("name", "albo_number", "albo_region")}
            update["albo_verified"] = False
            update["verified_at"] = None
            update["psychotherapist_verified"] = False
        if not profile["psychotherapist"]:
            update["psychotherapist_verified"] = False
        update["updated_at"] = now_iso()
        await db.psychologists.update_one({"_id": psy["_id"]}, {"$set": update})
        return psy_public({**psy, **update})

    @router.post("/me/password")
    async def change_password(data: PasswordIn, psy: Annotated[dict, Depends(current_psy)]):
        if not await asyncio.to_thread(check_password, data.current, psy["password_hash"]):
            raise HTTPException(400, "La password attuale non è corretta")
        new_hash = await asyncio.to_thread(hash_password, data.new)
        # Gli accessi aperti sugli altri dispositivi smettono di valere; questo riceve un token nuovo
        doc = await db.psychologists.find_one_and_update(
            {"_id": psy["_id"], "password_hash": psy["password_hash"]},
            {"$set": {"password_hash": new_hash, "reset": None}, "$inc": {"password_version": 1}},
            return_document=True,
        )
        if not doc:
            raise HTTPException(409, "La password è appena cambiata: entra di nuovo")
        return {"ok": True, "token": token_for(str(doc["_id"]), doc["password_version"])}

    # Notifiche sul telefono: l'app manda il codice del telefono dopo il permesso
    @router.put("/me/push-token")
    async def put_push_token(data: PushTokenIn, psy: Annotated[dict, Depends(current_psy)]):
        if not valid_token(data.token):
            raise HTTPException(400, "Codice notifiche non valido")
        await save_token(db, "psy", str(psy["_id"]), data.token)
        return {"ok": True}

    @router.post("/me/push-token/remove")
    async def remove_push_token(data: PushTokenIn, psy: Annotated[dict, Depends(current_psy)]):
        await remove_token(db, "psy", str(psy["_id"]), data.token)
        return {"ok": True}

    @router.post("/me/delete")
    async def delete_me(data: DeletePsyIn, psy: Annotated[dict, Depends(current_psy)]):
        """Step 12: cancella l'account. Serve la password, per sicurezza."""
        if not await asyncio.to_thread(check_password, data.password, psy["password_hash"]):
            raise HTTPException(400, "La password non è corretta")
        closed = await delete_psychologist(db, str(psy["_id"]))
        return {"ok": True, "closed_requests": closed}

    # ---------- Step 9: richieste e lettura del racconto ----------
    async def verified_psy(psy: Annotated[dict, Depends(current_psy)]) -> dict:
        if not psy.get("albo_verified"):
            raise HTTPException(403, "Il tuo profilo è ancora in verifica")
        return psy

    async def my_request(session_id: str, psy: dict) -> Session:
        doc = None
        if ObjectId.is_valid(session_id):
            doc = await db.sessions.find_one({"_id": ObjectId(session_id), "match.chosen_id": str(psy["_id"])})
        s = Session.from_mongo(doc) if doc else None
        # Dopo un rifiuto o la scadenza il racconto non è più visibile
        if not s or request_status(s.match) not in ("pending", "accepted"):
            raise HTTPException(404, "Richiesta non trovata")
        return s

    async def alias_of(person_id: str) -> str:
        p = await db.persons.find_one({"_id": ObjectId(person_id)}, {"alias": 1})
        return unseal(p["alias"]) if p else "Persona"

    def request_summary(s: Session, alias: str) -> dict:
        c = s.choices
        return {
            "id": s.id,
            "alias": alias,
            "status": request_status(s.match),
            "priority": is_priority(s),
            "chosen_at": s.match.chosen_at,
            "expires_at": s.match.expires_at,
            "responded_at": s.match.responded_at,
            "themes": c.themes if c else [],
            "mode": c.mode if c else None,
            "city": c.city if c else None,
            "max_budget_eur": c.max_budget_eur if c else None,
            "booking": booking_summary(s.booking),
        }

    async def with_unread(item: dict, s: Session) -> dict:
        q: dict = {"session_id": s.id, "sender": "person"}
        if s.match.psy_read_at:
            q["created_at"] = {"$gt": s.match.psy_read_at}
        accepted = item["status"] == "accepted"
        item["unread"] = await db.messages.count_documents(q) if accepted else 0
        # Un messaggio non letto in cui è scattato il controllo del pericolo rende la conversazione urgente
        item["unread_risk"] = bool(accepted and await db.messages.count_documents({**q, "risk.0": {"$exists": True}}))
        return item

    @router.get("/requests")
    async def requests_list(psy: Annotated[dict, Depends(verified_psy)]):
        items = []
        async for doc in db.sessions.find({"match.chosen_id": str(psy["_id"])}):
            s = Session.from_mongo(doc)
            if request_status(s.match) in ("pending", "accepted"):
                items.append(await with_unread(request_summary(s, await alias_of(s.person_id)), s))
        # Prima le chat con un messaggio urgente non letto, poi le richieste in attesa con priorità,
        # poi le altre in attesa (le più vecchie prima), poi le accettate
        items.sort(key=lambda r: (not r["unread_risk"], r["status"] != "pending", not r["priority"], r["chosen_at"] or ""))
        return {"requests": items}

    @router.get("/requests/{session_id}")
    async def request_detail(session_id: str, psy: Annotated[dict, Depends(verified_psy)]):
        s = await my_request(session_id, psy)
        out = request_summary(s, await alias_of(s.person_id))
        out["hours"] = [hours_label(b) for b in s.choices.hours] if s.choices else []
        out["gender_preference"] = s.choices.gender if s.choices else None
        out["story"] = [
            {"idx": p.idx, "start_s": p.start_s, "text": p.text} for p in (s.review.parts if s.review else []) if not p.excluded
        ]
        out["mode_story"] = s.mode
        r = s.analysis.result if s.analysis and s.analysis.status == "done" else None
        cited = lambda items: [c.model_dump() for c in items]  # noqa: E731
        out["analysis"] = (
            {
                "summary": cited(r.summary),
                "themes": cited(r.themes),
                "about_psychologist": cited(r.preferences.about_psychologist),
                "questions": cited(r.questions),
                "risk_level": r.risk_level,
                "risk_notes": cited(r.risk_notes),
                "citations_not_found": r.citations_not_found,
            }
            if r
            else None
        )
        out["risk"] = {
            "keywords": sorted({c for f in s.risk_flags for c in f.categories}),
            "emergency_screen": [{"choice": e.choice, "at_s": e.at_s, "moment": e.moment} for e in s.emergency_events],
            "safety_answer": s.safety.answer if s.safety else None,
        }
        return out

    async def respond(session_id: str, psy: dict, status: str, extra: dict) -> dict:
        s = await my_request(session_id, psy)
        now = datetime.now(timezone.utc).isoformat()
        res = await db.sessions.update_one(
            {
                "_id": ObjectId(s.id),
                "match.chosen_id": str(psy["_id"]),
                "match.status": "pending",
                "match.expires_at": {"$gt": now},
            },
            {"$set": {"match.status": status, "match.responded_at": now, **extra}},
        )
        if res.matched_count == 0:
            raise HTTPException(409, "La richiesta non è più in attesa")
        # Avviso generico: non dice se è stata accettata o no (lo si vede solo aprendo l'app)
        notify_later(db, "person", s.person_id, "person_update")
        return {"status": status}

    @router.post("/requests/{session_id}/accept")
    async def accept(session_id: str, psy: Annotated[dict, Depends(verified_psy)]):
        return await respond(session_id, psy, "accepted", {})

    @router.post("/requests/{session_id}/decline")
    async def decline(session_id: str, data: DeclineIn, psy: Annotated[dict, Depends(verified_psy)]):
        # Il motivo resta solo per noi (non viene mostrato alla persona)
        reason = (data.reason or "").strip()
        return await respond(session_id, psy, "declined", {"match.decline_reason": seal(reason) if reason else None})

    return router
