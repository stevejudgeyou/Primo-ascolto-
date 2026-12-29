"""Step 13 (prima parte): supervisione tra professionisti.

Solo per psicologi verificati sull'Albo.
- "Offro supervisione": lo psicologo attiva l'offerta (approccio, temi, modalità, tariffa, presentazione).
- Richiesta: chi chiede sceglie dall'elenco e scrive il motivo, senza dati che rendano riconoscibile il paziente
  (lo dichiara con una casella; in più blocchiamo codici fiscali, email e numeri di telefono).
- Il supervisore ha 48 ore per accettare o rifiutare. Dopo l'accettazione i due si scrivono in una chat cifrata.
- Quota della piattaforma: 20 € a supervisione individuale (decisione di Stefano). Per ora è solo indicata:
  i pagamenti in app arriveranno con Stripe.
"""
import json
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Annotated, List, Literal, Optional

from bson import ObjectId
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from analysis import THEMES
from push import notify_later

SUPERVISION_FEE_EUR = 20  # quota fissa a supervisione individuale, IVA inclusa
GROUP_FEE_EUR = 6  # a partecipante, supervisione di gruppo (seconda parte, valore da confermare)
SPONSOR_EUR_MONTH = 19  # sponsorizzazione (da confermare)
REQUEST_HOURS = 48
MAX_TEXT = 2000

# Dati che rendono riconoscibile una persona: non devono finire nelle richieste di supervisione
_PATIENT_DATA = [
    (re.compile(r"\b[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\b", re.I), "un codice fiscale"),
    (re.compile(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", re.I), "un indirizzo email"),
    (re.compile(r"(?:\+?\d[\s.\-]?){9,}"), "un numero di telefono"),
]


def patient_data_found(text: str) -> Optional[str]:
    for rx, what in _PATIENT_DATA:
        if rx.search(text):
            return what
    return None


def check_text(text: str) -> str:
    text = text.strip()
    if not text:
        raise HTTPException(400, "Il testo non può essere vuoto")
    what = patient_data_found(text)
    if what:
        raise HTTPException(
            400, f"Sembra che il testo contenga {what}. Togli i dati che possono rendere riconoscibile il paziente."
        )
    return text


class OfferIn(BaseModel):
    active: bool
    approach: str = Field(default="", max_length=120)  # es. "cognitivo-comportamentale"
    themes: List[str] = Field(default=[], max_length=10)
    modes: List[Literal["online", "di persona"]] = Field(default=[], max_length=2)
    city: Optional[str] = Field(default=None, max_length=60)
    fee_eur: int = Field(default=0, ge=0, le=1000)
    bio: str = Field(default="", max_length=600)


class RequestIn(BaseModel):
    supervisor_id: str
    reason: str = Field(min_length=1, max_length=MAX_TEXT)
    mode: Literal["online", "di persona"]
    no_patient_data: bool


class GroupIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    description: str = Field(default="", max_length=1000)
    themes: List[str] = Field(min_length=1, max_length=5)
    mode: Literal["online", "di persona"]
    city: Optional[str] = Field(default=None, max_length=60)
    starts_at: datetime
    duration_min: int = Field(ge=30, le=240)
    max_participants: int = Field(ge=2, le=8)
    fee_eur: int = Field(ge=0, le=1000)  # a partecipante


class JoinIn(BaseModel):
    no_patient_data: bool


class TextIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT)


def now() -> datetime:
    return datetime.now(timezone.utc)


def clean_offer(d: OfferIn) -> dict:
    o = d.model_dump()
    o["approach"] = " ".join(o["approach"].split())
    o["bio"] = o["bio"].strip()
    themes = []
    for t in o["themes"]:
        t = t.strip().lower()
        if t not in THEMES:
            raise HTTPException(400, f"Tema sconosciuto: {t}")
        if t not in themes:
            themes.append(t)
    o["themes"] = themes
    o["modes"] = sorted(set(o["modes"]), key=["online", "di persona"].index)
    city = " ".join((o.get("city") or "").split()) or None
    o["city"] = city if "di persona" in o["modes"] else None
    if o["active"]:
        if not o["approach"]:
            raise HTTPException(400, "Indica il tuo approccio")
        if not themes:
            raise HTTPException(400, "Scegli almeno un tema")
        if not o["modes"]:
            raise HTTPException(400, "Scegli online, di persona o entrambi")
        if "di persona" in o["modes"] and not city:
            raise HTTPException(400, "Indica la città in cui ricevi di persona")
    return o


def supervisor_public(doc: dict) -> dict:
    o = doc.get("supervision") or {}
    return {
        "id": str(doc["_id"]),
        "name": doc["name"],
        "albo_region": doc.get("albo_region"),
        "approach": o.get("approach", ""),
        "themes": o.get("themes", []),
        "modes": o.get("modes", []),
        "city": o.get("city"),
        "fee_eur": o.get("fee_eur", 0),
        "bio": o.get("bio", ""),
        "sponsored": is_sponsored(doc),
    }


def is_sponsored(doc: dict) -> bool:
    until = doc.get("sponsor_until")
    return bool(until) and datetime.fromisoformat(until) > now()


def status_of(r: dict) -> str:
    if r["status"] == "pending" and datetime.fromisoformat(r["expires_at"]) <= now():
        return "expired"
    return r["status"]


def group_open(g: dict) -> bool:
    return g["status"] == "open" and datetime.fromisoformat(g["starts_at"]) > now()


def build_router(db, current_psy) -> APIRouter:
    router = APIRouter(prefix="/psy")
    fernet = Fernet(os.environ["DATA_ENC_KEY"].encode())

    def enc(obj) -> str:
        return fernet.encrypt(json.dumps(obj, ensure_ascii=False).encode()).decode()

    def dec(token: str):
        return json.loads(fernet.decrypt(token.encode()).decode())

    async def verified(psy: Annotated[dict, Depends(current_psy)]) -> dict:
        if not psy.get("albo_verified"):
            raise HTTPException(403, "La supervisione è riservata ai profili verificati sull'Albo")
        return psy

    async def names(ids: List[str]) -> dict:
        out = {}
        async for d in db.psychologists.find({"_id": {"$in": [ObjectId(i) for i in ids if ObjectId.is_valid(i)]}}, {"name": 1}):
            out[str(d["_id"])] = d["name"]
        return out

    async def unread(r: dict, me: str, key: str = "request_id") -> int:
        since = (r.get("read_at") or {}).get(me)
        q: dict = {key: str(r["_id"]), "sender": {"$ne": me}}
        if since:
            q["created_at"] = {"$gt": since}
        return await db.supervision_messages.count_documents(q)

    async def request_public(r: dict, me: str, people: dict, with_reason: bool = True) -> dict:
        role = "supervisor" if r["supervisor_id"] == me else "requester"
        other = r["requester_id"] if role == "supervisor" else r["supervisor_id"]
        out = {
            "id": str(r["_id"]),
            "role": role,
            "other_name": people.get(other, "Profilo non più disponibile"),
            "mode": r["mode"],
            "status": status_of(r),
            "created_at": r["created_at"],
            "expires_at": r["expires_at"],
            "responded_at": r.get("responded_at"),
            "fee_eur": r["fee_eur"],
            "platform_fee_eur": r["platform_fee_eur"],
            "unread": await unread(r, me),
        }
        if with_reason:
            out["reason"] = dec(r["reason_enc"])
        return out

    async def my_request(request_id: str, psy: dict) -> dict:
        me = str(psy["_id"])
        r = None
        if ObjectId.is_valid(request_id):
            r = await db.supervision_requests.find_one(
                {"_id": ObjectId(request_id), "$or": [{"requester_id": me}, {"supervisor_id": me}]}
            )
        if not r:
            raise HTTPException(404, "Richiesta non trovata")
        return r

    # ---------- "Offro supervisione" ----------
    @router.get("/me/supervision")
    async def get_offer(psy: Annotated[dict, Depends(verified)]):
        return {"offer": psy.get("supervision"), "platform_fee_eur": SUPERVISION_FEE_EUR}

    @router.put("/me/supervision")
    async def put_offer(data: OfferIn, psy: Annotated[dict, Depends(verified)]):
        offer = {**clean_offer(data), "updated_at": now().isoformat()}
        await db.psychologists.update_one({"_id": psy["_id"]}, {"$set": {"supervision": offer}})
        return {"offer": offer, "platform_fee_eur": SUPERVISION_FEE_EUR}

    # ---------- elenco dei supervisori ----------
    @router.get("/supervisors")
    async def supervisors(psy: Annotated[dict, Depends(verified)], theme: Optional[str] = None):
        q: dict = {"albo_verified": True, "demo": False, "supervision.active": True, "_id": {"$ne": psy["_id"]}}
        if theme:
            q["supervision.themes"] = theme
        out = [supervisor_public(d) async for d in db.psychologists.find(q).sort("name", 1).limit(200)]
        # Sponsorizzati in cima, con l'etichetta (solo qui, nell'area professionisti)
        out.sort(key=lambda x: not x["sponsored"])
        return {"supervisors": out, "themes": THEMES, "platform_fee_eur": SUPERVISION_FEE_EUR}

    # ---------- richieste ----------
    @router.post("/supervision/requests", status_code=201)
    async def create_request(data: RequestIn, psy: Annotated[dict, Depends(verified)]):
        if not data.no_patient_data:
            raise HTTPException(400, "Conferma di non aver inserito dati che rendono riconoscibile il paziente")
        reason = check_text(data.reason)
        me = str(psy["_id"])
        sup = None
        if ObjectId.is_valid(data.supervisor_id) and data.supervisor_id != me:
            sup = await db.psychologists.find_one(
                {"_id": ObjectId(data.supervisor_id), "albo_verified": True, "demo": False, "supervision.active": True}
            )
        if not sup:
            raise HTTPException(404, "Questo profilo non offre supervisione in questo momento")
        if data.mode not in sup["supervision"]["modes"]:
            raise HTTPException(400, "Questa modalità non è offerta")
        # Una sola richiesta aperta per volta verso la stessa persona
        open_one = await db.supervision_requests.find_one(
            {"requester_id": me, "supervisor_id": data.supervisor_id,
             "$or": [{"status": "accepted"}, {"status": "pending", "expires_at": {"$gt": now().isoformat()}}]}
        )
        if open_one:
            raise HTTPException(409, "Hai già una richiesta aperta con questo profilo")
        ts = now()
        doc = {
            "requester_id": me,
            "supervisor_id": data.supervisor_id,
            "reason_enc": enc(reason),
            "mode": data.mode,
            "status": "pending",
            "created_at": ts.isoformat(),
            "expires_at": (ts + timedelta(hours=REQUEST_HOURS)).isoformat(),
            "fee_eur": sup["supervision"].get("fee_eur", 0),
            "platform_fee_eur": SUPERVISION_FEE_EUR,
            "read_at": {},
        }
        res = await db.supervision_requests.insert_one(doc)
        doc["_id"] = res.inserted_id
        notify_later(db, "psy", data.supervisor_id, "psy_supervision_request")
        return await request_public(doc, me, {data.supervisor_id: sup["name"]})

    @router.get("/supervision/requests")
    async def list_requests(psy: Annotated[dict, Depends(verified)]):
        me = str(psy["_id"])
        docs = [d async for d in db.supervision_requests.find(
            {"$or": [{"requester_id": me}, {"supervisor_id": me}]}).sort("created_at", -1).limit(200)]
        people = await names([d["requester_id"] for d in docs] + [d["supervisor_id"] for d in docs])
        items = [await request_public(d, me, people, with_reason=False) for d in docs]
        return {
            "received": [i for i in items if i["role"] == "supervisor"],
            "sent": [i for i in items if i["role"] == "requester"],
        }

    @router.get("/supervision/requests/{request_id}")
    async def get_request(request_id: str, psy: Annotated[dict, Depends(verified)]):
        r = await my_request(request_id, psy)
        return await request_public(r, str(psy["_id"]), await names([r["requester_id"], r["supervisor_id"]]))

    async def respond(request_id: str, psy: dict, status: str) -> dict:
        r = await my_request(request_id, psy)
        if r["supervisor_id"] != str(psy["_id"]):
            raise HTTPException(403, "Solo chi riceve la richiesta può rispondere")
        ts = now().isoformat()
        res = await db.supervision_requests.update_one(
            {"_id": r["_id"], "status": "pending", "expires_at": {"$gt": ts}},
            {"$set": {"status": status, "responded_at": ts}},
        )
        if res.matched_count == 0:
            raise HTTPException(409, "La richiesta non è più in attesa")
        # Avviso generico: se ha accettato o no si vede solo aprendo l'app
        notify_later(db, "psy", r["requester_id"], "psy_supervision_update")
        r = await db.supervision_requests.find_one({"_id": r["_id"]})
        return await request_public(r, str(psy["_id"]), await names([r["requester_id"], r["supervisor_id"]]))

    @router.post("/supervision/requests/{request_id}/accept")
    async def accept(request_id: str, psy: Annotated[dict, Depends(verified)]):
        return await respond(request_id, psy, "accepted")

    @router.post("/supervision/requests/{request_id}/decline")
    async def decline(request_id: str, psy: Annotated[dict, Depends(verified)]):
        return await respond(request_id, psy, "declined")

    # ---------- chat ----------
    async def accepted_request(request_id: str, psy: dict) -> dict:
        r = await my_request(request_id, psy)
        if status_of(r) != "accepted":
            raise HTTPException(409, "La chat si apre quando la richiesta è accettata")
        return r

    @router.get("/supervision/requests/{request_id}/chat")
    async def get_chat(request_id: str, psy: Annotated[dict, Depends(verified)]):
        me = str(psy["_id"])
        r = await accepted_request(request_id, psy)
        msgs = [
            {"id": str(m["_id"]), "mine": m["sender"] == me, "text": dec(m["text_enc"]), "created_at": m["created_at"]}
            async for m in db.supervision_messages.find({"request_id": request_id}).sort("created_at", 1)
        ]
        await db.supervision_requests.update_one({"_id": r["_id"]}, {"$set": {f"read_at.{me}": now().isoformat()}})
        return {"messages": msgs}

    @router.post("/supervision/requests/{request_id}/chat")
    async def send(request_id: str, data: TextIn, psy: Annotated[dict, Depends(verified)]):
        me = str(psy["_id"])
        r = await accepted_request(request_id, psy)
        text = check_text(data.text)
        ts = now().isoformat()
        res = await db.supervision_messages.insert_one(
            {"request_id": request_id, "sender": me, "text_enc": enc(text), "created_at": ts}
        )
        await db.supervision_requests.update_one({"_id": r["_id"]}, {"$set": {f"read_at.{me}": ts}})
        notify_later(db, "psy", r["requester_id"] if me == r["supervisor_id"] else r["supervisor_id"], "psy_supervision_message")
        return {"id": str(res.inserted_id), "mine": True, "text": text, "created_at": ts}

    # ---------- Supervisione di gruppo ----------
    async def group_public(g: dict, me: str, people: dict) -> dict:
        role = "leader" if g["supervisor_id"] == me else "participant" if me in g["participants"] else None
        out = {
            "id": str(g["_id"]),
            "title": g["title"],
            "description": g["description"],
            "themes": g["themes"],
            "mode": g["mode"],
            "city": g.get("city"),
            "starts_at": g["starts_at"],
            "duration_min": g["duration_min"],
            "max_participants": g["max_participants"],
            "spots_left": g["max_participants"] - len(g["participants"]),
            "fee_eur": g["fee_eur"],
            "platform_fee_eur": g["platform_fee_eur"],
            "supervisor_name": people.get(g["supervisor_id"], "Profilo non più disponibile"),
            "status": g["status"],
            "role": role,
            "unread": await unread(g, me, "group_id") if role else 0,
        }
        if role == "leader":
            out["participants"] = [people.get(p, "?") for p in g["participants"]]
        return out

    async def groups_public(docs: List[dict], me: str) -> List[dict]:
        ids = {d["supervisor_id"] for d in docs} | {p for d in docs for p in d["participants"]}
        people = await names(list(ids))
        return [await group_public(d, me, people) for d in docs]

    async def get_group(group_id: str) -> dict:
        g = await db.supervision_groups.find_one({"_id": ObjectId(group_id)}) if ObjectId.is_valid(group_id) else None
        if not g:
            raise HTTPException(404, "Gruppo non trovato")
        return g

    @router.post("/supervision/groups", status_code=201)
    async def create_group(data: GroupIn, psy: Annotated[dict, Depends(verified)]):
        if not (psy.get("supervision") or {}).get("active"):
            raise HTTPException(403, "Per creare un gruppo attiva prima \"Offro supervisione\"")
        starts = data.starts_at if data.starts_at.tzinfo else data.starts_at.replace(tzinfo=timezone.utc)
        if starts <= now() + timedelta(hours=1):
            raise HTTPException(400, "Scegli una data e un'ora future (almeno tra un'ora)")
        themes = clean_offer(OfferIn(active=False, themes=data.themes))["themes"]
        city = " ".join((data.city or "").split()) or None
        if data.mode == "di persona" and not city:
            raise HTTPException(400, "Indica la città dell'incontro")
        doc = {
            "supervisor_id": str(psy["_id"]),
            "title": check_text(data.title),
            "description": check_text(data.description) if data.description.strip() else "",
            "themes": themes,
            "mode": data.mode,
            "city": city if data.mode == "di persona" else None,
            "starts_at": starts.astimezone(timezone.utc).isoformat(),
            "duration_min": data.duration_min,
            "max_participants": data.max_participants,
            "fee_eur": data.fee_eur,
            "platform_fee_eur": GROUP_FEE_EUR,
            "participants": [],
            "status": "open",
            "created_at": now().isoformat(),
            "read_at": {},
        }
        res = await db.supervision_groups.insert_one(doc)
        doc["_id"] = res.inserted_id
        return await group_public(doc, str(psy["_id"]), {str(psy["_id"]): psy["name"]})

    @router.get("/supervision/groups")
    async def list_groups(psy: Annotated[dict, Depends(verified)]):
        me = str(psy["_id"])
        ts = now().isoformat()
        upcoming = [d async for d in db.supervision_groups.find(
            {"status": "open", "starts_at": {"$gt": ts}, "supervisor_id": {"$ne": me}, "participants": {"$ne": me}}
        ).sort("starts_at", 1).limit(100)]
        mine = [d async for d in db.supervision_groups.find(
            {"$or": [{"supervisor_id": me}, {"participants": me}]}).sort("starts_at", -1).limit(100)]
        return {
            "upcoming": await groups_public(upcoming, me),
            "mine": await groups_public(mine, me),
            "platform_fee_eur": GROUP_FEE_EUR,
        }

    @router.get("/supervision/groups/{group_id}")
    async def group_detail(group_id: str, psy: Annotated[dict, Depends(verified)]):
        g = await get_group(group_id)
        return (await groups_public([g], str(psy["_id"])))[0]

    @router.post("/supervision/groups/{group_id}/join")
    async def join(group_id: str, data: JoinIn, psy: Annotated[dict, Depends(verified)]):
        if not data.no_patient_data:
            raise HTTPException(400, "Conferma che non porterai dati che rendono riconoscibili i pazienti")
        me = str(psy["_id"])
        g = await get_group(group_id)
        if g["supervisor_id"] == me:
            raise HTTPException(409, "Sei tu a condurre questo gruppo")
        if not group_open(g):
            raise HTTPException(409, "Le iscrizioni a questo gruppo sono chiuse")
        res = await db.supervision_groups.update_one(
            {"_id": g["_id"], "status": "open", "participants": {"$ne": me},
             "$expr": {"$lt": [{"$size": "$participants"}, "$max_participants"]}},
            {"$push": {"participants": me}},
        )
        if res.modified_count != 1:
            raise HTTPException(409, "Sei già iscritto o i posti sono finiti")
        return (await groups_public([await get_group(group_id)], me))[0]

    @router.post("/supervision/groups/{group_id}/leave")
    async def leave(group_id: str, psy: Annotated[dict, Depends(verified)]):
        me = str(psy["_id"])
        g = await get_group(group_id)
        if me not in g["participants"]:
            raise HTTPException(409, "Non sei iscritto a questo gruppo")
        if not group_open(g):
            raise HTTPException(409, "L'incontro è già iniziato o è stato annullato")
        await db.supervision_groups.update_one({"_id": g["_id"]}, {"$pull": {"participants": me}})
        return (await groups_public([await get_group(group_id)], me))[0]

    @router.post("/supervision/groups/{group_id}/cancel")
    async def cancel(group_id: str, psy: Annotated[dict, Depends(verified)]):
        me = str(psy["_id"])
        g = await get_group(group_id)
        if g["supervisor_id"] != me:
            raise HTTPException(403, "Solo chi conduce il gruppo può annullarlo")
        if g["status"] != "open":
            raise HTTPException(409, "Il gruppo è già annullato")
        await db.supervision_groups.update_one({"_id": g["_id"]}, {"$set": {"status": "cancelled", "cancelled_at": now().isoformat()}})
        # Si rilegge: qualcuno può essersi iscritto un attimo prima
        for p in (await get_group(group_id))["participants"]:
            notify_later(db, "psy", p, "psy_supervision_update")
        return (await groups_public([await get_group(group_id)], me))[0]

    async def member_group(group_id: str, psy: dict) -> dict:
        me = str(psy["_id"])
        g = await get_group(group_id)
        if g["supervisor_id"] != me and me not in g["participants"]:
            raise HTTPException(403, "La chat è solo per chi partecipa al gruppo")
        return g

    @router.get("/supervision/groups/{group_id}/chat")
    async def group_chat(group_id: str, psy: Annotated[dict, Depends(verified)]):
        me = str(psy["_id"])
        g = await member_group(group_id, psy)
        docs = [m async for m in db.supervision_messages.find({"group_id": group_id}).sort("created_at", 1)]
        people = await names(list({m["sender"] for m in docs}))
        msgs = [
            {"id": str(m["_id"]), "mine": m["sender"] == me, "author": people.get(m["sender"], "?"),
             "text": dec(m["text_enc"]), "created_at": m["created_at"]}
            for m in docs
        ]
        await db.supervision_groups.update_one({"_id": g["_id"]}, {"$set": {f"read_at.{me}": now().isoformat()}})
        return {"messages": msgs}

    @router.post("/supervision/groups/{group_id}/chat")
    async def group_send(group_id: str, data: TextIn, psy: Annotated[dict, Depends(verified)]):
        me = str(psy["_id"])
        g = await member_group(group_id, psy)
        if g["status"] != "open":
            raise HTTPException(409, "Il gruppo è stato annullato")
        text = check_text(data.text)
        ts = now().isoformat()
        res = await db.supervision_messages.insert_one({"group_id": group_id, "sender": me, "text_enc": enc(text), "created_at": ts})
        await db.supervision_groups.update_one({"_id": g["_id"]}, {"$set": {f"read_at.{me}": ts}})
        for p in {g["supervisor_id"], *g["participants"]} - {me}:
            notify_later(db, "psy", p, "psy_supervision_message")
        return {"id": str(res.inserted_id), "mine": True, "author": psy["name"], "text": text, "created_at": ts}

    return router


async def delete_for_psychologist(db, psy_id: str) -> None:
    """Step 12 + 13: cancellando l'account si cancellano anche le sue richieste di supervisione e le chat."""
    ids = [str(r["_id"]) async for r in db.supervision_requests.find(
        {"$or": [{"requester_id": psy_id}, {"supervisor_id": psy_id}]}, {"_id": 1})]
    if ids:
        await db.supervision_messages.delete_many({"request_id": {"$in": ids}})
        await db.supervision_requests.delete_many({"_id": {"$in": [ObjectId(i) for i in ids]}})
    # Gruppi: quelli che conduce si cancellano con le chat; da quelli a cui partecipa esce
    led = [str(g["_id"]) async for g in db.supervision_groups.find({"supervisor_id": psy_id}, {"_id": 1})]
    if led:
        await db.supervision_messages.delete_many({"group_id": {"$in": led}})
        await db.supervision_groups.delete_many({"_id": {"$in": [ObjectId(i) for i in led]}})
    await db.supervision_groups.update_many({"participants": psy_id}, {"$pull": {"participants": psy_id}})
    await db.supervision_messages.delete_many({"group_id": {"$exists": True}, "sender": psy_id})
