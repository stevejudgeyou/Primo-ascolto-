"""Step 10: "I miei dati" della persona e chat persona-psicologo.

Decisione di Stefano: non si offrono servizi in anonimato. La persona è anonima solo nello smistamento;
nel profilo inserisce i dati anagrafici e quelli per la fattura (salvati cifrati) e li condivide con
lo psicologo scelto insieme al primo messaggio, dopo che la richiesta è stata accettata.

La chat è solo testo, cifrata nel database. I messaggi della persona passano dal controllo del pericolo:
se scatta, la persona vede i numeri di emergenza e lo psicologo vede il messaggio segnato.
Ogni messaggio manda una notifica generica sul telefono (push.py), mai il testo.
"""
import json
import os
import re
from datetime import datetime, timezone
from typing import Annotated, List, Optional

from bson import ObjectId
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from datacrypt import seal, unseal
from models import Person
from push import notify_later
from risk import detect as detect_risk
from story import Session, request_status

MAX_MESSAGE = 2000
TAX_CODE_RE = re.compile(r"^[A-Z0-9]{16}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^\+?[0-9 ]{6,20}$")


class IdentityIn(BaseModel):
    first_name: str = Field(min_length=1, max_length=60)
    last_name: str = Field(min_length=1, max_length=60)
    tax_code: str = Field(min_length=16, max_length=16)
    street: str = Field(min_length=2, max_length=120)  # via e numero civico
    postal_code: str = Field(min_length=5, max_length=5)
    city: str = Field(min_length=1, max_length=60)
    province: str = Field(min_length=2, max_length=2)
    email: str = Field(max_length=120)
    phone: str = Field(max_length=20)


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_MESSAGE)
    share_identity: bool = False


class PsyMessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_MESSAGE)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def clean_identity(d: IdentityIn) -> dict:
    out = {
        "first_name": " ".join(d.first_name.split()),
        "last_name": " ".join(d.last_name.split()),
        "tax_code": d.tax_code.strip().upper(),
        "street": " ".join(d.street.split()),
        "postal_code": d.postal_code.strip(),
        "city": " ".join(d.city.split()),
        "province": d.province.strip().upper(),
        "email": d.email.strip().lower(),
        "phone": " ".join(d.phone.split()),
    }
    if not TAX_CODE_RE.match(out["tax_code"]):
        raise HTTPException(400, "Codice fiscale non valido")
    if not out["postal_code"].isdigit():
        raise HTTPException(400, "CAP non valido")
    if not out["province"].isalpha():
        raise HTTPException(400, "Provincia non valida (es. BO)")
    if not EMAIL_RE.match(out["email"]):
        raise HTTPException(400, "Email non valida")
    if not PHONE_RE.match(out["phone"]):
        raise HTTPException(400, "Telefono non valido")
    return out


def build_router(db, current_person, current_psy) -> APIRouter:
    router = APIRouter()
    fernet = Fernet(os.environ["DATA_ENC_KEY"].encode())

    def enc(obj) -> str:
        return fernet.encrypt(json.dumps(obj, ensure_ascii=False).encode()).decode()

    def dec(token: str):
        return json.loads(fernet.decrypt(token.encode()).decode())

    async def identity_of(person_id: str) -> Optional[dict]:
        p = await db.persons.find_one({"_id": ObjectId(person_id)}, {"identity_enc": 1})
        return dec(p["identity_enc"]) if p and p.get("identity_enc") else None

    # ---------- I miei dati ----------
    @router.get("/persons/me/identity")
    async def get_identity(person: Annotated[Person, Depends(current_person)]):
        return {"identity": await identity_of(person.id)}

    @router.put("/persons/me/identity")
    async def put_identity(data: IdentityIn, person: Annotated[Person, Depends(current_person)]):
        ident = clean_identity(data)
        await db.persons.update_one(
            {"_id": ObjectId(person.id)}, {"$set": {"identity_enc": enc(ident), "identity_updated_at": now_iso()}}
        )
        return {"identity": ident}

    # ---------- chat ----------
    async def accepted_session(query: dict) -> Session:
        doc = await db.sessions.find_one(query)
        s = Session.from_mongo(doc) if doc else None
        if not s:
            raise HTTPException(404, "Conversazione non trovata")
        if request_status(s.match) != "accepted":
            raise HTTPException(409, "La chat si apre quando lo psicologo accetta la richiesta")
        return s

    def by_id(session_id: str) -> dict:
        if not ObjectId.is_valid(session_id):
            raise HTTPException(404, "Conversazione non trovata")
        return {"_id": ObjectId(session_id)}

    async def messages_of(s: Session) -> List[dict]:
        out = []
        # Solo i messaggi con lo psicologo di adesso, mai quelli con uno precedente
        async for m in db.messages.find({"session_id": s.id, "psy_id": s.match.chosen_id}).sort("created_at", 1):
            out.append(
                {
                    "id": str(m["_id"]),
                    "sender": m["sender"],
                    "text": dec(m["text_enc"]),
                    "created_at": m["created_at"],
                    "risk": bool(m.get("risk")),
                }
            )
        return out

    async def unread(session_id: str, from_sender: str, since: Optional[str]) -> int:
        q: dict = {"session_id": session_id, "sender": from_sender}
        if since:
            q["created_at"] = {"$gt": since}
        return await db.messages.count_documents(q)

    async def add_message(s: Session, sender: str, text: str, risk: List[str]) -> dict:
        doc = {
            "session_id": s.id,
            "psy_id": s.match.chosen_id,
            "sender": sender,
            "text_enc": enc(text),
            "risk": [seal(r) for r in risk],
            "created_at": now_iso(),
        }
        res = await db.messages.insert_one(doc)
        return {"id": str(res.inserted_id), "sender": sender, "text": text, "created_at": doc["created_at"], "risk": bool(risk)}

    # persona
    @router.get("/sessions/{session_id}/chat")
    async def person_chat(session_id: str, person: Annotated[Person, Depends(current_person)]):
        s = await accepted_session({**by_id(session_id), "person_id": person.id})
        await db.sessions.update_one({"_id": ObjectId(s.id)}, {"$set": {"match.person_read_at": now_iso()}})
        chosen = next((p for p in s.match.proposals if p.psychologist_id == s.match.chosen_id), None)
        return {
            "psychologist_name": chosen.psychologist["name"] if chosen else "",
            "identity_shared": bool(s.match.identity_shared_at),
            "has_identity": (await identity_of(person.id)) is not None,
            "messages": await messages_of(s),
        }

    @router.get("/sessions/{session_id}/chat/unread")
    async def person_unread(session_id: str, person: Annotated[Person, Depends(current_person)]):
        doc = await db.sessions.find_one({**by_id(session_id), "person_id": person.id}, {"match": 1})
        if not doc or not doc.get("match"):
            raise HTTPException(404, "Conversazione non trovata")
        return {"unread": await unread(session_id, "psy", doc["match"].get("person_read_at"))}

    @router.post("/sessions/{session_id}/chat")
    async def person_send(session_id: str, data: MessageIn, person: Annotated[Person, Depends(current_person)]):
        s = await accepted_session({**by_id(session_id), "person_id": person.id})
        text = data.text.strip()
        if not text:
            raise HTTPException(400, "Il messaggio è vuoto")
        if not s.match.identity_shared_at:
            # Primo messaggio: si condividono i dati (decisione di Stefano)
            if not data.share_identity:
                raise HTTPException(409, "Con il primo messaggio condividi i tuoi dati con lo psicologo")
            if await identity_of(person.id) is None:
                raise HTTPException(409, "Prima completa i tuoi dati")
            await db.sessions.update_one(
                {"_id": ObjectId(s.id), "match.identity_shared_at": None}, {"$set": {"match.identity_shared_at": now_iso()}}
            )
        risk = detect_risk(text)
        msg = await add_message(s, "person", text, risk)
        await db.sessions.update_one({"_id": ObjectId(s.id)}, {"$set": {"match.person_read_at": msg["created_at"]}})
        notify_later(db, "psy", s.match.chosen_id, "psy_urgent_message" if risk else "psy_new_message")
        return {"message": msg, "risk": bool(risk)}

    # psicologo
    async def psy_session(session_id: str, psy: dict) -> Session:
        if not psy.get("albo_verified"):
            raise HTTPException(403, "Il tuo profilo è ancora in verifica")
        return await accepted_session({**by_id(session_id), "match.chosen_id": str(psy["_id"])})

    @router.get("/psy/requests/{session_id}/chat")
    async def psy_chat(session_id: str, psy: Annotated[dict, Depends(current_psy)]):
        s = await psy_session(session_id, psy)
        await db.sessions.update_one({"_id": ObjectId(s.id)}, {"$set": {"match.psy_read_at": now_iso()}})
        alias = unseal((await db.persons.find_one({"_id": ObjectId(s.person_id)}, {"alias": 1}) or {}).get("alias", "Persona"))
        shared = bool(s.match.identity_shared_at)
        return {
            "alias": alias,
            "identity": await identity_of(s.person_id) if shared else None,
            "messages": await messages_of(s),
        }

    @router.post("/psy/requests/{session_id}/chat")
    async def psy_send(session_id: str, data: PsyMessageIn, psy: Annotated[dict, Depends(current_psy)]):
        s = await psy_session(session_id, psy)
        text = data.text.strip()
        if not text:
            raise HTTPException(400, "Il messaggio è vuoto")
        msg = await add_message(s, "psy", text, [])
        await db.sessions.update_one({"_id": ObjectId(s.id)}, {"$set": {"match.psy_read_at": msg["created_at"]}})
        notify_later(db, "person", s.person_id, "person_new_message")
        return {"message": msg}

    return router
