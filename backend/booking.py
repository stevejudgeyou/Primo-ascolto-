"""Prenotare il primo incontro dentro l'app.

1. Lo psicologo che ha accettato propone da 1 a 6 orari, online o nel suo studio, e il prezzo dell'incontro.
2. La persona ne sceglie uno. Se non ha ancora condiviso i suoi dati, lo fa qui (come con il primo messaggio
   in chat: decisione di Stefano, niente servizi in anonimato).
3. Tutti e due possono spostarlo o disdirlo finché non è iniziato:
   - la persona sceglie un altro degli orari proposti, oppure ne chiede altri;
   - lo psicologo propone orari nuovi, e quello di prima non vale più da subito.

Dopo una disdetta, di chiunque dei due, la persona può scegliere subito un altro psicologo (story.change_option).

Nessun pagamento nell'app: il prezzo è solo indicato e si paga allo psicologo. Non può superare la tariffa che
la persona ha visto quando l'ha scelto.

Giorno e ora di un incontro con uno psicologo sono un dato delicato: nel database sono cifrati (datacrypt.py),
gli avvisi sul telefono sono generici (push.py) e tutto si cancella insieme al racconto o cambiando psicologo.
Promemoria: il giorno prima e il giorno stesso l'app lo ricorda appena si apre (soon) e parte un avviso generico
(reminders.remind_meetings). "Aggiungi al calendario" dà un appuntamento senza nomi né dettagli (calendar_file).
Gli orari si scrivono e si leggono sempre nell'ora italiana, qualunque sia l'ora del telefono.
"""
import asyncio
import contextlib
import hashlib
import secrets
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, List, Literal, Optional
from zoneinfo import ZoneInfo

import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from datacrypt import seal_obj, unseal
from hours import label as hours_label
from models import Person
from push import notify_later
from story import Booking, Session, booking_end, find_psychologist, request_status

ROME = ZoneInfo("Europe/Rome")
MAX_SLOTS = 6
MAX_DAYS = 60
MIN_NOTICE = timedelta(hours=1)  # un orario tra pochi minuti nessuno lo vedrebbe in tempo
FIRST_HOUR, LAST_HOUR = 7, 22
DEFAULT_MINUTES = 50
LOCK_SECONDS = 10
CALENDAR_LINK_MINUTES = 5

DAYS = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"]
MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre",
          "novembre", "dicembre"]


class SlotIn(BaseModel):
    day: date
    time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    mode: Literal["online", "di persona"]


class ProposeIn(BaseModel):
    slots: List[SlotIn] = Field(min_length=1, max_length=MAX_SLOTS)
    minutes: int = Field(ge=15, le=240)
    fee_eur: int = Field(ge=0, le=1000)  # 0 = gratuito
    place: Optional[str] = Field(default=None, max_length=160)
    online_info: Optional[str] = Field(default=None, max_length=300)
    rev: Optional[str] = Field(default=None, max_length=40)


class ChooseSlotIn(BaseModel):
    slot_id: str = Field(min_length=1, max_length=40)
    rev: str = Field(max_length=40)
    share_identity: bool = False


class RevIn(BaseModel):
    rev: str = Field(max_length=40)


def now() -> datetime:
    return datetime.now(timezone.utc)


def label(iso: str) -> str:
    """ "lunedì 11 gennaio, ore 15:30" nell'ora italiana. L'anno solo se è lontano nel tempo."""
    d = datetime.fromisoformat(iso).astimezone(ROME)
    year = f" {d.year}" if abs(d - now()) > timedelta(days=300) else ""
    return f"{DAYS[d.weekday()]} {d.day} {MONTHS[d.month - 1]}{year}, ore {d:%H:%M}"


def is_open(b: Optional[Booking]) -> bool:
    """C'è un incontro fissato che non è ancora iniziato?"""
    return bool(b and b.status == "booked" and datetime.fromisoformat(b.data.start) > now())


def status_of(b: Optional[Booking]) -> str:
    """none, proposed, booked, asked (la persona chiede altri orari), cancelled, past (l'incontro è finito)."""
    if not b:
        return "none"
    return "past" if b.status == "booked" and booking_end(b) <= now() else b.status


def soon(b: Optional[Booking]) -> Optional[str]:
    """ "oggi alle 15:30" o "domani alle 15:30", nell'ora italiana. None se è più lontano, già iniziato o non fissato."""
    if not is_open(b):
        return None
    d = datetime.fromisoformat(b.data.start).astimezone(ROME)
    day = {0: "oggi", 1: "domani"}.get((d.date() - now().astimezone(ROME).date()).days)
    return f"{day} alle {d:%H:%M}" if day else None


def calendar_file(s: Session, b: Booking) -> str:
    """L'incontro per il calendario del telefono, con due promemoria.

    Il calendario può essere condiviso o vedersi a schermo bloccato: dentro c'è solo "Appuntamento", senza nomi,
    luogo o collegamento. L'UID è sempre lo stesso, così chi lo aggiunge di nuovo dopo uno spostamento può aggiornarlo."""
    utc = lambda d: d.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")  # noqa: E731
    changed = datetime.fromisoformat(b.updated_at)
    alarms = [x for t in ("-P1D", "-PT1H")
              for x in ("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Appuntamento", f"TRIGGER:{t}", "END:VALARM")]
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Appuntamenti//IT", "METHOD:PUBLISH", "BEGIN:VEVENT",
        f"UID:{hashlib.sha256(('calendario:' + s.id).encode()).hexdigest()[:32]}",
        f"SEQUENCE:{int(changed.timestamp()) // 60}", f"DTSTAMP:{utc(changed)}",
        f"DTSTART:{utc(datetime.fromisoformat(b.data.start))}", f"DTEND:{utc(booking_end(b))}",
        "SUMMARY:Appuntamento", "CLASS:PRIVATE", *alarms, "END:VEVENT", "END:VCALENDAR",
    ]
    return "\r\n".join(lines) + "\r\n"


def summary(b: Optional[Booking]) -> Optional[dict]:
    """Per gli elenchi: a che punto è, e quando se l'incontro è fissato."""
    if not b:
        return None
    booked = b.status == "booked"
    return {"status": status_of(b), "label": label(b.data.start) if booked else None,
            "mode": b.data.mode if booked else None, "by": b.by, "soon": soon(b),
            "previous_label": label(b.data.previous) if b.data.previous else None}


def clean(text: Optional[str]) -> Optional[str]:
    return " ".join((text or "").split()) or None


def build_router(db, current_person, current_psy, jwt_secret: str, jwt_alg: str) -> APIRouter:
    router = APIRouter()

    # ---------- comuni ----------
    async def accepted(session_id: str, owner: dict) -> Session:
        doc = None
        if ObjectId.is_valid(session_id):
            doc = await db.sessions.find_one({"_id": ObjectId(session_id), **owner})
        s = Session.from_mongo(doc) if doc else None
        if not s:
            raise HTTPException(404, "Richiesta non trovata")
        if request_status(s.match) != "accepted":
            raise HTTPException(409, "Gli incontri si fissano dopo che lo psicologo ha accettato la richiesta")
        return s

    async def psy_session(session_id: str, psy: dict) -> Session:
        if not psy.get("albo_verified"):
            raise HTTPException(403, "Il tuo profilo è ancora in verifica")
        return await accepted(session_id, {"match.chosen_id": str(psy["_id"])})

    def seen_fee(s: Session) -> Optional[int]:
        """La tariffa che la persona ha visto nella scheda quando ha scelto."""
        p = next((p for p in s.match.proposals if p.psychologist_id == s.match.chosen_id), None)
        return p.psychologist.get("fee_eur") if p else None

    @contextlib.asynccontextmanager
    async def psy_lock(psy_id: str):
        """Un solo cambio alla volta nell'agenda di uno psicologo: due persone non possono prendere la stessa ora.

        Il blocco scade da solo dopo LOCK_SECONDS, se il server si ferma a metà."""
        me, key = secrets.token_hex(8), {"_id": ObjectId(psy_id) if ObjectId.is_valid(psy_id) else psy_id}
        for _ in range(30):
            at = now()
            res = await db.psychologists.update_one(
                {**key, "$or": [{"booking_lock": None}, {"booking_lock.until": {"$lt": at.isoformat()}}]},
                {"$set": {"booking_lock": {"by": me, "until": (at + timedelta(seconds=LOCK_SECONDS)).isoformat()}}},
            )
            if res.matched_count:
                break
            await asyncio.sleep(0.1)
        else:
            raise HTTPException(409, "Riprova tra un attimo")
        try:
            yield
        finally:
            await db.psychologists.update_one({**key, "booking_lock.by": me}, {"$unset": {"booking_lock": ""}})

    async def busy(psy_id: str, but: str) -> list:
        """Le ore già prese da altri incontri fissati con questo psicologo."""
        out = []
        q = {"match.chosen_id": psy_id, "match.status": "accepted", "booking.status": "booked"}
        async for doc in db.sessions.find(q, {"booking": 1}):
            if str(doc["_id"]) != but:
                b = Booking.from_doc(doc["booking"])
                out.append((datetime.fromisoformat(b.data.start), booking_end(b)))
        return out

    def is_free(start: str, minutes: int, taken: list) -> bool:
        a = datetime.fromisoformat(start)
        z = a + timedelta(minutes=minutes)
        return not any(a < end and begin < z for begin, end in taken)

    async def save(s: Session, b: Booking) -> Booking:
        """Salva solo se nel frattempo l'altra persona non ha cambiato niente."""
        old = s.booking.rev if s.booking else None
        b.rev = secrets.token_hex(8)
        b.updated_at = now().isoformat()
        doc = b.model_dump()
        doc["data"] = seal_obj(doc["data"])
        res = await db.sessions.update_one(
            {"_id": ObjectId(s.id), "match.chosen_id": s.match.chosen_id, "match.chosen_at": s.match.chosen_at,
             "match.status": "accepted", "booking.rev": old},
            {"$set": {"booking": doc}},
        )
        if res.matched_count == 0:
            raise HTTPException(409, "La situazione è cambiata: ricarica e riprova")
        return b

    def check_rev(s: Session, rev: Optional[str]) -> None:
        if rev != (s.booking.rev if s.booking else None):
            raise HTTPException(409, "Nel frattempo è cambiato qualcosa: ricontrolla prima di confermare")

    async def view(s: Session, b: Optional[Booking], for_person: bool) -> dict:
        out: dict = {"status": status_of(b), "rev": b.rev if b else None}
        if not b:
            return out
        d = b.data
        slots = [x for x in d.slots if datetime.fromisoformat(x.start) > now() and x.start != d.start]
        if for_person and slots:
            # Un'ora presa da un'altra persona sparisce, senza dire perché
            taken = await busy(s.match.chosen_id, s.id)
            slots = [x for x in slots if is_free(x.start, d.minutes, taken)]
        return out | {
            "by": b.by,
            "updated_at": b.updated_at,
            "slots": [{"id": x.id, "label": label(x.start), "mode": x.mode} for x in slots],
            "label": label(d.start) if d.start else None,
            "soon": soon(b),
            "mode": d.mode,
            "previous_label": label(d.previous) if d.previous else None,
            "can_change": is_open(b),
            "minutes": d.minutes,
            "fee_eur": d.fee_eur,
            "place": d.place,
            "online_info": d.online_info,
        }

    def drop(b: Booking, status: str, by: str) -> Booking:
        """Toglie l'incontro fissato, ricordando quale era per poterlo dire all'altra persona."""
        d = b.data.model_copy(update={"previous": b.data.start if is_open(b) else None, "start": None, "mode": None})
        free = status == "cancelled" and (is_open(b) or b.free_to_change)
        return b.model_copy(update={"status": status, "by": by, "free_to_change": free, "data": d})

    # ---------- persona ----------
    async def person_view(s: Session, b: Optional[Booking], person: Person) -> dict:
        doc = await db.persons.find_one({"_id": ObjectId(person.id)}, {"identity_enc": 1}) or {}
        psy = await find_psychologist(db, s.match.chosen_id)
        chosen = next((p for p in s.match.proposals if p.psychologist_id == s.match.chosen_id), None)
        return {
            **await view(s, b, True),
            "psychologist_name": chosen.psychologist["name"] if chosen else "",
            "psychologist_available": bool(psy and psy.get("albo_verified")),
            "free_to_change": bool(b and b.free_to_change),
            "identity_shared": bool(s.match.identity_shared_at),
            "has_identity": bool(doc.get("identity_enc")),
        }

    @router.get("/sessions/{session_id}/booking")
    async def person_get(session_id: str, person: Annotated[Person, Depends(current_person)]):
        s = await accepted(session_id, {"person_id": person.id})
        return await person_view(s, s.booking, person)

    @router.post("/sessions/{session_id}/booking/choose")
    async def choose(session_id: str, data: ChooseSlotIn, person: Annotated[Person, Depends(current_person)]):
        s = await accepted(session_id, {"person_id": person.id})
        psy_id = s.match.chosen_id
        async with psy_lock(psy_id):
            s = await accepted(session_id, {"person_id": person.id})
            check_rev(s, data.rev)
            b = s.booking
            slot = next((x for x in b.data.slots if x.id == data.slot_id), None) if b else None
            if not slot or not (b.status == "proposed" or is_open(b)):
                raise HTTPException(409, "Questo orario non è più disponibile: scegline un altro")
            psy = await find_psychologist(db, psy_id)
            if s.match.chosen_id != psy_id or not psy or not psy.get("albo_verified"):
                raise HTTPException(409, "In questo momento lo psicologo non è disponibile")
            if datetime.fromisoformat(slot.start) <= now() or not is_free(slot.start, b.data.minutes, await busy(psy_id, s.id)):
                raise HTTPException(409, "Questo orario non è più disponibile: scegline un altro")
            if not s.match.identity_shared_at:
                if not data.share_identity:
                    raise HTTPException(409, "Per fissare l'incontro condividi i tuoi dati con lo psicologo")
                if not await db.persons.find_one({"_id": ObjectId(person.id), "identity_enc": {"$type": "string"}}, {"_id": 1}):
                    raise HTTPException(409, "Prima completa i tuoi dati")
            d = b.data.model_copy(update={"start": slot.start, "mode": slot.mode, "previous": b.data.start if is_open(b) else None})
            b = await save(s, b.model_copy(update={"status": "booked", "by": "person", "free_to_change": False, "data": d}))
            if not s.match.identity_shared_at:
                s.match.identity_shared_at = now().isoformat()
                await db.sessions.update_one(
                    {"_id": ObjectId(s.id), "match.chosen_id": psy_id, "match.status": "accepted", "match.identity_shared_at": None},
                    {"$set": {"match.identity_shared_at": s.match.identity_shared_at}},
                )
        notify_later(db, "psy", psy_id, "psy_booking_update")
        return await person_view(s, b, person)

    @router.post("/sessions/{session_id}/booking/ask")
    async def ask(session_id: str, data: RevIn, person: Annotated[Person, Depends(current_person)]):
        """Nessun orario va bene: lo psicologo ne propone altri. Se c'era un incontro fissato, è disdetto."""
        s = await accepted(session_id, {"person_id": person.id})
        check_rev(s, data.rev)
        if not s.booking or status_of(s.booking) not in ("proposed", "cancelled") and not is_open(s.booking):
            raise HTTPException(409, "Ora non puoi chiedere altri orari: scrivi in chat")
        b = await save(s, drop(s.booking, "asked", "person"))
        notify_later(db, "psy", s.match.chosen_id, "psy_booking_update")
        return await person_view(s, b, person)

    @router.post("/sessions/{session_id}/booking/cancel")
    async def person_cancel(session_id: str, data: RevIn, person: Annotated[Person, Depends(current_person)]):
        s = await accepted(session_id, {"person_id": person.id})
        check_rev(s, data.rev)
        if not is_open(s.booking):
            raise HTTPException(409, "Non c'è un incontro da disdire")
        b = await save(s, drop(s.booking, "cancelled", "person"))
        notify_later(db, "psy", s.match.chosen_id, "psy_booking_update")
        return await person_view(s, b, person)

    @router.post("/sessions/{session_id}/booking/calendar-link")
    async def person_calendar(session_id: str, person: Annotated[Person, Depends(current_person)]):
        return calendar_link(await accepted(session_id, {"person_id": person.id}), "person:" + person.id)

    # ---------- calendario (link valido pochi minuti, come il PDF del consenso) ----------
    def calendar_link(s: Session, who: str) -> dict:
        if not is_open(s.booking):
            raise HTTPException(409, "Non c'è un incontro in programma")
        exp = now() + timedelta(minutes=CALENDAR_LINK_MINUTES)
        token = jwt.encode({"purpose": "booking-ics", "sid": s.id, "who": who, "exp": exp}, jwt_secret, algorithm=jwt_alg)
        return {"path": f"/booking/calendar/{token}"}

    @router.get("/booking/calendar/{token}")
    async def calendar(token: str):
        gone = HTTPException(404, "Link scaduto: torna nell'app e riprova")
        try:
            claims = jwt.decode(token, jwt_secret, algorithms=[jwt_alg])
        except jwt.PyJWTError:
            raise gone
        kind, _, owner = str(claims.get("who", "")).partition(":")
        field = {"person": "person_id", "psy": "match.chosen_id"}.get(kind)
        if claims.get("purpose") != "booking-ics" or not field:
            raise gone
        s = await accepted(str(claims.get("sid", "")), {field: owner})
        if not is_open(s.booking):
            raise gone
        return Response(
            calendar_file(s, s.booking),
            media_type="text/calendar; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="appuntamento.ics"', "Cache-Control": "no-store"},
        )

    # ---------- psicologo ----------
    @router.post("/psy/requests/{session_id}/booking/calendar-link")
    async def psy_calendar(session_id: str, psy: Annotated[dict, Depends(current_psy)]):
        return calendar_link(await psy_session(session_id, psy), "psy:" + str(psy["_id"]))

    async def psy_view(s: Session, b: Optional[Booking], psy: dict) -> dict:
        studio = psy.get("studio") or {}
        alias = unseal((await db.persons.find_one({"_id": ObjectId(s.person_id)}, {"alias": 1}) or {}).get("alias", "Persona"))
        fee = seen_fee(s)
        return {
            **await view(s, b, False),
            "alias": alias,
            "wanted_mode": s.choices.mode if s.choices else None,
            "wanted_hours": [hours_label(b) for b in s.choices.hours] if s.choices else [],
            # Valori da cui partire: l'ultima proposta, oppure il profilo e i dati dello studio
            "form": {
                "modes": psy["modes"],
                "minutes": b.data.minutes if b else studio.get("session_minutes") or DEFAULT_MINUTES,
                "fee_eur": b.data.fee_eur if b else (psy["fee_eur"] if fee is None else min(fee, psy["fee_eur"])),
                "max_fee_eur": fee,
                "place": (b.data.place if b else None) or studio.get("address") or "",
                "online_info": (b.data.online_info if b else None) or "",
                "max_slots": MAX_SLOTS,
                "max_days": MAX_DAYS,
            },
        }

    @router.get("/psy/requests/{session_id}/booking")
    async def psy_get(session_id: str, psy: Annotated[dict, Depends(current_psy)]):
        s = await psy_session(session_id, psy)
        return await psy_view(s, s.booking, psy)

    @router.post("/psy/requests/{session_id}/booking")
    async def propose(session_id: str, data: ProposeIn, psy: Annotated[dict, Depends(current_psy)]):
        s = await psy_session(session_id, psy)
        check_rev(s, data.rev)
        fee = seen_fee(s)
        if fee is not None and data.fee_eur > fee:
            raise HTTPException(400, f"La persona ti ha scelto vedendo una tariffa di {fee} €: il prezzo non può essere più alto")
        modes = {x.mode for x in data.slots}
        if not modes <= set(psy["modes"]):
            raise HTTPException(400, "Nel tuo profilo non c'è questo tipo di incontro: aggiungilo lì, poi riprova")
        place = clean(data.place) if "di persona" in modes else None
        if "di persona" in modes and len(place or "") < 5:
            raise HTTPException(400, "Scrivi l'indirizzo per gli incontri di persona")
        taken = await busy(s.match.chosen_id, s.id)
        slots, mine = [], []
        for x in sorted(data.slots, key=lambda x: (x.day, x.time)):
            local = datetime.combine(x.day, time.fromisoformat(x.time), ROME)
            start = local.astimezone(timezone.utc)
            iso = start.isoformat()
            if not FIRST_HOUR <= local.hour <= LAST_HOUR:
                raise HTTPException(400, f"Scegli un orario tra le {FIRST_HOUR} e le {LAST_HOUR}")
            if start < now() + MIN_NOTICE:
                raise HTTPException(400, f"{label(iso)}: è già passato o è troppo vicino")
            if start > now() + timedelta(days=MAX_DAYS):
                raise HTTPException(400, f"Puoi proporre orari fino a {MAX_DAYS} giorni da oggi")
            if not is_free(iso, data.minutes, taken):
                raise HTTPException(409, f"{label(iso)}: hai già un altro incontro")
            if not is_free(iso, data.minutes, mine):
                raise HTTPException(400, f"{label(iso)}: si sovrappone a un altro degli orari che proponi")
            mine.append((start, start + timedelta(minutes=data.minutes)))
            slots.append({"id": secrets.token_hex(6), "start": iso, "mode": x.mode})
        b = Booking(
            status="proposed", by="psy", rev="", updated_at="", psy_active_at=now().isoformat(),
            free_to_change=bool(s.booking and s.booking.free_to_change),
            data={
                "slots": slots, "minutes": data.minutes, "fee_eur": data.fee_eur, "place": place,
                "online_info": clean(data.online_info) if "online" in modes else None,
                "previous": s.booking.data.start if is_open(s.booking) else None,
            },
        )
        b = await save(s, b)
        notify_later(db, "person", s.person_id, "person_update")
        return await psy_view(s, b, psy)

    @router.post("/psy/requests/{session_id}/booking/cancel")
    async def psy_cancel(session_id: str, data: RevIn, psy: Annotated[dict, Depends(current_psy)]):
        """Disdice l'incontro fissato, oppure ritira gli orari proposti."""
        s = await psy_session(session_id, psy)
        check_rev(s, data.rev)
        if not is_open(s.booking) and status_of(s.booking) != "proposed":
            raise HTTPException(409, "Non c'è un incontro da disdire")
        b = drop(s.booking, "cancelled", "psy")
        b.data.slots = []
        b.psy_active_at = now().isoformat()
        b = await save(s, b)
        notify_later(db, "person", s.person_id, "person_update")
        return await psy_view(s, b, psy)

    return router
