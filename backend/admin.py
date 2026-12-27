"""Step 11: il pannello di Stefano.

- Accesso riservato: l'account admin si crea solo da riga di comando (admin_psy.py crea-admin EMAIL),
  dall'app nessuno può registrarsi come admin.
- Dopo la password serve un secondo codice, dal telefono (admin_2fa.py).
- Approva o revoca gli psicologi dopo aver controllato l'Albo.
- Step 13: attiva la sponsorizzazione (19 €/mese, solo indicata finché non ci sono i pagamenti).
  Decisione di Stefano: lo sponsorizzato compare solo nell'area professionisti (in cima all'elenco dei
  supervisori, con l'etichetta). Mai nello smistamento IA delle persone, mai nell'emergenza.
- Vede i numeri dell'app e gli avvisi per le priorità rimaste senza risposta.
  Per privacy non vede racconti, chat né dati delle persone.
"""
import asyncio
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal, Optional

import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from admin_2fa import check_second, enable, pending_secret, refuse_if_locked, replace_recovery_codes, setup_view
from psy import LOCK_MINUTES, MAX_FAILED_LOGINS, _DUMMY_HASH, check_password, norm_email
from ratelimit import per_ip
from story import Session, is_priority, request_status
from supervision import SPONSOR_EUR_MONTH

ADMIN_TOKEN_HOURS = 12
CODE_MINUTES = 5  # tempo per scrivere il codice dopo la password
SETUP_MINUTES = 30  # tempo per installare l'app dei codici e collegarla
ALERT_HOURS = 12
ALBO_URL = "https://www.psy.it/"


class SponsorIn(BaseModel):
    months: int = Field(ge=1, le=12)


class PsychotherapistIn(BaseModel):
    confirmed: bool


class LoginIn(BaseModel):
    email: str = Field(max_length=120)
    password: str = Field(max_length=200)


class TicketIn(BaseModel):
    ticket: str = Field(max_length=1000)


class CodeIn(BaseModel):
    code: str = Field(min_length=1, max_length=40)


class TicketCodeIn(TicketIn, CodeIn):
    pass


def now() -> datetime:
    return datetime.now(timezone.utc)


def psy_admin_view(d: dict) -> dict:
    return {
        "id": str(d["_id"]),
        "name": d["name"],
        "email": d.get("email"),
        "gender": d.get("gender"),
        "albo_number": d.get("albo_number"),
        "albo_region": d.get("albo_region"),
        "themes": d.get("themes", []),
        "modes": d.get("modes", []),
        "city": d.get("city"),
        "fee_eur": d.get("fee_eur"),
        "albo_verified": d.get("albo_verified", False),
        "psychotherapist": d.get("psychotherapist", False),
        "psychotherapist_verified": d.get("psychotherapist_verified", False),
        "verified_at": d.get("verified_at"),
        "active": d.get("active", True),
        "created_at": d.get("created_at"),
        "sponsor_until": d.get("sponsor_until"),
        "verified_as": None if d.get("albo_verified") else d.get("verified_as"),  # com'era quando è stato approvato
        "offers_supervision": bool((d.get("supervision") or {}).get("active")),
    }


def build_router(db, jwt_secret: str, jwt_alg: str) -> APIRouter:
    router = APIRouter(prefix="/admin")
    bearer = HTTPBearer(auto_error=False)

    async def current_admin(creds: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)]) -> dict:
        if not creds:
            raise HTTPException(401, "Accesso richiesto")
        try:
            payload = jwt.decode(creds.credentials, jwt_secret, algorithms=[jwt_alg])
            if payload.get("role") != "admin":
                raise ValueError
            doc = await db.admins.find_one({"_id": ObjectId(payload["sub"])})
            # Gli accessi aperti prima del secondo codice non hanno "sv": non valgono più
            if not doc or not doc.get("totp") or payload["sv"] != doc["sv"]:
                raise ValueError
        except Exception:
            raise HTTPException(401, "Accesso non valido: entra di nuovo")
        return doc

    def sign(doc: dict, role: str, **duration) -> str:
        claims = {"sub": str(doc["_id"]), "role": role, "sv": doc.get("sv") or 0, "iat": now(), "exp": now() + timedelta(**duration),
                  "jti": secrets.token_hex(8)}
        return jwt.encode(claims, jwt_secret, algorithm=jwt_alg)

    def session(doc: dict) -> dict:
        return {
            "token": sign(doc, "admin", hours=ADMIN_TOKEN_HOURS),
            "email": doc["email"],
            "recovery_codes_left": len(doc.get("recovery_codes", [])),
        }

    async def from_ticket(ticket: str, role: str) -> tuple[dict, str]:
        """Il passaggio a metà tra password e codice: da solo non apre il pannello. Restituisce account e id del passaggio."""
        try:
            payload = jwt.decode(ticket, jwt_secret, algorithms=[jwt_alg])
            if payload.get("role") != role:
                raise ValueError
            doc = await db.admins.find_one({"_id": ObjectId(payload["sub"])})
            if not doc or payload["sv"] != (doc.get("sv") or 0):
                raise ValueError
        except Exception:
            raise HTTPException(401, "È passato troppo tempo: ricomincia da email e password.")
        return doc, payload["jti"]

    @router.post("/login", dependencies=[Depends(per_ip("admin-login"))])
    async def login(data: LoginIn):
        doc = await db.admins.find_one({"email": norm_email(data.email)})
        wrong = HTTPException(401, "Email o password non corretti")
        if not doc:
            await asyncio.to_thread(check_password, data.password, _DUMMY_HASH)
            raise wrong
        refuse_if_locked(doc)
        if not await asyncio.to_thread(check_password, data.password, doc["password_hash"]):
            failed = doc.get("failed_logins", 0) + 1
            update = {"failed_logins": failed}
            if failed >= MAX_FAILED_LOGINS:
                update = {"failed_logins": 0, "locked_until": (now() + timedelta(minutes=LOCK_MINUTES)).isoformat()}
            # Il filtro evita di accorciare un blocco messo nel frattempo per troppi codici sbagliati
            await db.admins.update_one({"_id": doc["_id"], "locked_until": doc.get("locked_until")}, {"$set": update})
            raise wrong
        # "locked_until" non si tocca: chi conosce la password non deve poter togliere quel blocco
        await db.admins.update_one({"_id": doc["_id"]}, {"$set": {"failed_logins": 0}})
        # La password da sola non apre il pannello: manca il codice (o la sua attivazione, la prima volta)
        if doc.get("totp"):
            return {"step": "code", "ticket": sign(doc, "admin-code", minutes=CODE_MINUTES)}
        return {"step": "setup", "ticket": sign(doc, "admin-setup", minutes=SETUP_MINUTES)}

    @router.post("/login/code", dependencies=[Depends(per_ip("admin-code"))])
    async def login_code(data: TicketCodeIn):
        doc, _ = await from_ticket(data.ticket, "admin-code")
        return session(await check_second(db, doc, data.code))

    @router.post("/2fa/setup", dependencies=[Depends(per_ip("admin-setup"))])
    async def setup(data: TicketIn):
        doc, setup_id = await from_ticket(data.ticket, "admin-setup")
        return setup_view(await pending_secret(db, doc, setup_id), doc["email"])

    @router.post("/2fa/enable", dependencies=[Depends(per_ip("admin-code"))])
    async def enable_code(data: TicketCodeIn):
        doc, setup_id = await from_ticket(data.ticket, "admin-setup")
        doc, codes = await enable(db, doc, setup_id, data.code)
        return {**session(doc), "recovery_codes": codes}

    @router.get("/me")
    async def me(admin: Annotated[dict, Depends(current_admin)]):
        return {"email": admin["email"], "recovery_codes_left": len(admin.get("recovery_codes", []))}

    @router.post("/2fa/recovery-codes", dependencies=[Depends(per_ip("admin-code"))])
    async def recovery_codes(data: CodeIn, admin: Annotated[dict, Depends(current_admin)]):
        """Codici di riserva nuovi: i vecchi non valgono più."""
        return {"recovery_codes": await replace_recovery_codes(db, await check_second(db, admin, data.code))}

    @router.post("/2fa/change-phone", dependencies=[Depends(per_ip("admin-code"))])
    async def change_phone(data: CodeIn, admin: Annotated[dict, Depends(current_admin)]):
        """Il telefono vecchio resta valido finché quello nuovo non è confermato."""
        doc = await check_second(db, admin, data.code)
        return {"ticket": sign(doc, "admin-setup", minutes=SETUP_MINUTES)}

    @router.get("/psychologists")
    async def psychologists(
        admin: Annotated[dict, Depends(current_admin)], status: Literal["pending", "verified"] = "pending"
    ):
        q = {"demo": False, "albo_verified": status == "verified"}
        items = [psy_admin_view(d) async for d in db.psychologists.find(q).sort("created_at", 1)]
        # In cima chi aspetta il controllo del titolo di psicoterapeuta
        items.sort(key=lambda p: not p["psychotherapist"] or p["psychotherapist_verified"])
        return {"psychologists": items, "albo_url": ALBO_URL, "sponsor_eur_month": SPONSOR_EUR_MONTH}

    async def set_verified(psy_id: str, verified: bool) -> dict:
        if not ObjectId.is_valid(psy_id):
            raise HTTPException(404, "Psicologo non trovato")
        update = {"albo_verified": verified, "verified_at": now().isoformat() if verified else None}
        res = await db.psychologists.find_one_and_update(
            {"_id": ObjectId(psy_id), "demo": False},
            {"$set": update, "$unset": {"verified_as": ""}},
            return_document=True,
        )
        if not res:
            raise HTTPException(404, "Psicologo non trovato")
        return psy_admin_view(res)

    @router.post("/psychologists/{psy_id}/verify")
    async def verify(psy_id: str, admin: Annotated[dict, Depends(current_admin)]):
        return await set_verified(psy_id, True)

    @router.post("/psychologists/{psy_id}/revoke")
    async def revoke(psy_id: str, admin: Annotated[dict, Depends(current_admin)]):
        return await set_verified(psy_id, False)

    @router.post("/psychologists/{psy_id}/psychotherapist")
    async def psychotherapist(psy_id: str, data: PsychotherapistIn, admin: Annotated[dict, Depends(current_admin)]):
        """Esito del controllo sull'Albo. Se non risulta, si toglie anche la dichiarazione."""
        if not ObjectId.is_valid(psy_id):
            raise HTTPException(404, "Psicologo non trovato")
        update = {"psychotherapist_verified": data.confirmed}
        if not data.confirmed:
            update["psychotherapist"] = False
        res = await db.psychologists.find_one_and_update(
            {"_id": ObjectId(psy_id), "demo": False, "psychotherapist": True}, {"$set": update}, return_document=True
        )
        if not res:
            raise HTTPException(409, "Questo profilo non dichiara di essere psicoterapeuta")
        return psy_admin_view(res)

    @router.post("/psychologists/{psy_id}/sponsor")
    async def sponsor(psy_id: str, data: SponsorIn, admin: Annotated[dict, Depends(current_admin)]):
        """Attiva o allunga la sponsorizzazione: i mesi si sommano alla scadenza attuale, se è nel futuro."""
        d = await db.psychologists.find_one({"_id": ObjectId(psy_id), "demo": False}) if ObjectId.is_valid(psy_id) else None
        if not d:
            raise HTTPException(404, "Psicologo non trovato")
        if not d.get("albo_verified"):
            raise HTTPException(409, "Si può sponsorizzare solo un profilo verificato")
        cur = d.get("sponsor_until")
        start = max(now(), datetime.fromisoformat(cur)) if cur else now()
        until = (start + timedelta(days=30 * data.months)).isoformat()
        res = await db.psychologists.find_one_and_update(
            {"_id": d["_id"]}, {"$set": {"sponsor_until": until}}, return_document=True
        )
        return psy_admin_view(res)

    @router.post("/psychologists/{psy_id}/unsponsor")
    async def unsponsor(psy_id: str, admin: Annotated[dict, Depends(current_admin)]):
        res = None
        if ObjectId.is_valid(psy_id):
            res = await db.psychologists.find_one_and_update(
                {"_id": ObjectId(psy_id), "demo": False}, {"$set": {"sponsor_until": None}}, return_document=True
            )
        if not res:
            raise HTTPException(404, "Psicologo non trovato")
        return psy_admin_view(res)

    @router.get("/stats")
    async def stats(admin: Annotated[dict, Depends(current_admin)]):
        requests = {"pending": 0, "accepted": 0, "declined": 0, "expired": 0}
        alerts = []
        limit = now() - timedelta(hours=ALERT_HOURS)
        names: dict = {}

        async def psy_name(pid: str) -> str:
            if pid not in names:
                d = await db.psychologists.find_one({"_id": ObjectId(pid) if ObjectId.is_valid(pid) else pid}, {"name": 1})
                names[pid] = d["name"] if d else "?"
            return names[pid]

        async for doc in db.sessions.find({"match.chosen_id": {"$ne": None}}):
            s = Session.from_mongo(doc)
            st = request_status(s.match)
            if st in requests:
                requests[st] += 1
            # Avviso: richiesta con priorità in attesa da più di 12 ore (niente contenuti, solo chi e da quanto)
            if st == "pending" and is_priority(s) and datetime.fromisoformat(s.match.chosen_at) < limit:
                hours = int((now() - datetime.fromisoformat(s.match.chosen_at)).total_seconds() // 3600)
                alerts.append({"kind": "priority_request", "psychologist": await psy_name(s.match.chosen_id),
                               "hours": hours, "since": s.match.chosen_at})

        # Avviso: messaggio urgente in chat non letto dallo psicologo da più di 12 ore
        async for m in db.messages.find({"sender": "person", "risk.0": {"$exists": True}, "created_at": {"$lt": limit.isoformat()}}):
            sdoc = await db.sessions.find_one({"_id": ObjectId(m["session_id"])}, {"match.psy_read_at": 1})
            read_at = ((sdoc or {}).get("match") or {}).get("psy_read_at")
            if not read_at or read_at < m["created_at"]:
                hours = int((now() - datetime.fromisoformat(m["created_at"])).total_seconds() // 3600)
                alerts.append({"kind": "urgent_message", "psychologist": await psy_name(m["psy_id"]),
                               "hours": hours, "since": m["created_at"]})
        alerts.sort(key=lambda a: a["since"])

        return {
            "persons": await db.persons.count_documents({}),
            "stories": await db.sessions.count_documents({"status": "recorded"}),
            "requests": requests,
            "psychologists": {
                "pending": await db.psychologists.count_documents({"demo": False, "albo_verified": False}),
                "verified": await db.psychologists.count_documents({"demo": False, "albo_verified": True}),
                "active": await db.psychologists.count_documents({"demo": False, "albo_verified": True, "active": True}),
                "psychotherapists_to_check": await db.psychologists.count_documents(
                    {"demo": False, "psychotherapist": True, "psychotherapist_verified": {"$ne": True}}
                ),
            },
            "alerts": alerts,
            "alert_hours": ALERT_HOURS,
        }

    return router
