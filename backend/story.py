"""Il racconto (Step 2-7).

Step 2: audio cifrato (Fernet) in GridFS, si può cancellare davvero; oppure testo a parti.
Step 3: trascrizione (vedi transcription.py).
Controllo del pericolo sul testo originale (vedi risk.py), prima di "Rileggi".
Step 4: "Rileggi": la persona corregge parole o toglie parti; l'originale resta salvato.
Step 5: analisi IA. Step 6: temi e preferenze. Step 7: scelta dello psicologo (vedi matching.py).
Step 12: l'audio si cancella appena la persona conferma il testo; il resto vedi retention.py.
"""
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Annotated, List, Literal, Optional

from bson import ObjectId
from cryptography.fernet import Fernet
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from gridfs import AsyncGridFSBucket
from gridfs.errors import NoFile
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from datacrypt import open_session_doc, seal, seal_obj, seal_session_doc, unseal, unseal_obj
from models import BaseDocument, Person
from matching import Proposal, Psychologist, psychologist_public, rank
from analysis import MODES, THEME_GROUPS, THEMES, Analysis, call_model, provider_name as analysis_provider, verify
from handover import keep_signed_consent
from hours import MAX_BANDS, Band, merged
from push import notify_later
from risk import detect as detect_risk
from transcription import Transcript, TranscriptionError, now_iso as t_now, provider_name, split_into_parts, transcribe

logger = logging.getLogger(__name__)

MAX_STORY_S = 15 * 60
MAX_AUDIO_BYTES = 60 * 1024 * 1024
# Trascrizione e analisi si pagano: per ogni racconto al massimo AI_TRIES tentativi in AI_TRIES_HOURS ore
AI_TRIES = 5
AI_TRIES_HOURS = 24


class TextPart(BaseModel):
    idx: int
    start_s: float
    text: str
    created_at: str


class AudioMeta(BaseModel):
    file_id: Optional[str] = None  # None = file cancellato (Step 12)
    mime: str
    size: int
    duration_s: float
    encrypted: bool = True
    uploaded_at: str
    deleted_at: Optional[str] = None


class Session(BaseDocument):
    person_id: str
    mode: Literal["audio", "text"]
    status: Literal["draft", "recorded"] = "draft"
    created_at: str
    finished_at: Optional[str] = None
    text_parts: List[TextPart] = []
    audio: Optional[AudioMeta] = None
    transcript: Optional[Transcript] = None
    risk_flags: List["RiskFlag"] = []
    emergency_events: List["EmergencyEvent"] = []
    safety: Optional["SafetyAnswer"] = None
    review: Optional["Review"] = None
    analysis: Optional[Analysis] = None
    choices: Optional["Choices"] = None
    match: Optional["Match"] = None
    booking: Optional["Booking"] = None  # il primo incontro con lo psicologo di adesso (booking.py)
    tried_ids: List[str] = []  # Step 9: psicologi che hanno rifiutato o non hanno risposto in tempo

    @classmethod
    def from_mongo(cls, doc: dict) -> "Session":
        # Il testo del racconto è cifrato nel database (datacrypt.py): qui torna leggibile, solo in memoria
        return cls.model_validate(open_session_doc(doc))

    def to_mongo(self) -> dict:
        return seal_session_doc(super().to_mongo())


class RiskFlag(BaseModel):
    source: Literal["text", "transcript", "review"]  # review = scritto correggendo il testo in "Rileggi"
    idx: int
    start_s: float
    categories: List[str]
    detected_at: str


class EmergencyEvent(BaseModel):
    choice: Literal["continue", "stop"]
    at_s: float  # minuto del racconto in cui è comparsa la schermata
    moment: Literal["story", "review", "analysis", "question"] = "story"  # il minuto conta solo per "story"
    at: str


class SafetyIn(BaseModel):
    answer: Literal["no", "yes", "skip"]  # skip = "Preferisco non rispondere"


class SafetyAnswer(SafetyIn):
    """La domanda fatta a tutti dopo il racconto (parole approvate da Stefano, 23/12/2026).

    Serve perché le frasi indirette sfuggono all'elenco di parole di risk.py. La risposta è cifrata nel
    database e la vede solo lo psicologo scelto.
    """
    at: str


class ReviewPart(BaseModel):
    idx: int
    start_s: float
    original: str
    text: str
    excluded: bool = False


class Review(BaseModel):
    parts: List[ReviewPart]
    created_at: str
    confirmed_at: Optional[str] = None


def sealed_review(review: "Review") -> dict:
    d = review.model_dump()
    for p in d["parts"]:
        p["original"], p["text"] = seal(p["original"]), seal(p["text"])
    return d




class ChoicesIn(BaseModel):
    """Step 6: temi e preferenze confermati dalla persona. Valgono più di quelli proposti dall'IA."""
    themes: List[str] = Field(min_length=1, max_length=5)
    mode: Literal["online", "di persona", "indifferente"]
    city: Optional[str] = Field(default=None, max_length=60)
    max_budget_eur: Optional[int] = Field(default=None, ge=0, le=1000)  # None = "non so"
    # Facoltativa: non dà punti, serve solo a decidere tra due psicologi alla pari (decisione di Stefano)
    gender: Literal["donna", "uomo", "indifferente"] = "indifferente"
    # Quando può fare gli incontri, ogni settimana (facoltativo): prima chi ha posto in quegli orari
    hours: List[Band] = Field(default_factory=list, max_length=MAX_BANDS)


class Choices(ChoicesIn):
    confirmed_at: str


class MatchProposal(Proposal):
    psychologist: dict  # la scheda com'era quando l'abbiamo proposta


class Match(BaseModel):
    """Step 7: la prima proposta è la "Scelta dell'AI", le altre sono dietro un tasto."""
    proposals: List[MatchProposal]
    created_at: str
    chosen_id: Optional[str] = None
    chosen_at: Optional[str] = None
    # Step 9: la richiesta allo psicologo scelto
    # "ended": lo psicologo ha cancellato il suo account (Step 12), oppure la persona ha chiuso
    # la richiesta perché non rispondeva o non è più verificato (ended_by "person")
    status: Optional[Literal["pending", "accepted", "declined", "expired", "ended"]] = None
    expires_at: Optional[str] = None
    responded_at: Optional[str] = None
    ended_at: Optional[str] = None
    ended_by: Optional[Literal["person"]] = None
    # Step 10: chat
    identity_shared_at: Optional[str] = None
    person_read_at: Optional[str] = None
    psy_read_at: Optional[str] = None


class BookingSlot(BaseModel):
    id: str
    start: str  # UTC
    mode: Literal["online", "di persona"]


class BookingData(BaseModel):
    """La parte cifrata nel database: quando, dove e come ci si vede dice già che la persona è seguita."""
    slots: List[BookingSlot] = []  # gli orari proposti
    minutes: int
    fee_eur: int
    place: Optional[str] = None
    online_info: Optional[str] = None
    start: Optional[str] = None  # l'orario scelto
    mode: Optional[Literal["online", "di persona"]] = None
    previous: Optional[str] = None  # l'incontro che era fissato prima di questo cambiamento


class Booking(BaseModel):
    """Il primo incontro (vedi booking.py)."""
    status: Literal["proposed", "booked", "asked", "cancelled"]
    by: Literal["person", "psy"]  # chi ha fatto l'ultimo cambiamento
    rev: str  # cambia a ogni modifica: nessuno conferma qualcosa che nel frattempo è cambiato
    updated_at: str
    psy_active_at: str  # l'ultima volta che lo psicologo ha proposto o disdetto: vale come una risposta
    # L'incontro è stato disdetto, da chiunque dei due: la persona può scegliere subito un altro psicologo.
    # Resta vero se lo psicologo propone altri orari; torna falso quando lei ne sceglie uno o ne chiede altri.
    free_to_change: bool = False
    data: BookingData

    @classmethod
    def from_doc(cls, doc: dict) -> "Booking":
        return cls.model_validate({**doc, "data": unseal_obj(doc["data"])})


def booking_end(b: Booking) -> datetime:
    return datetime.fromisoformat(b.data.start) + timedelta(minutes=b.data.minutes)


REQUEST_HOURS = 48


def request_status(m: Optional["Match"]) -> Optional[str]:
    """Lo stato vero della richiesta: una richiesta senza risposta dopo 48 ore è scaduta."""
    if not m or not m.chosen_id:
        return None
    if m.status == "pending" and m.expires_at and datetime.fromisoformat(m.expires_at) <= datetime.now(timezone.utc):
        return "expired"
    return m.status or "pending"


def can_choose_again(m: Optional["Match"]) -> bool:
    return not m or not m.chosen_id or request_status(m) in ("declined", "expired", "ended")


def has_meeting(s: "Session") -> bool:
    """C'è un incontro fissato che deve ancora esserci (o è in corso)?"""
    b = s.booking
    return bool(request_status(s.match) == "accepted" and b and b.status == "booked" and booking_end(b) > datetime.now(timezone.utc))


async def find_psychologist(db, psy_id: str) -> Optional[dict]:
    return await db.psychologists.find_one({"_id": ObjectId(psy_id) if ObjectId.is_valid(psy_id) else psy_id})


async def change_option(db, s: "Session") -> Optional[dict]:
    """La persona può cambiare psicologo in ogni momento. Qui si dice perché, così l'app usa le parole giuste.

    None se non c'è una richiesta in attesa o accettata. Il motivo ("reason"):
    - "unavailable": lo psicologo non è più verificato o non esiste più;
    - "cancelled": l'incontro è stato disdetto;
    - "no_reply": ha accettato ma non risponde da REQUEST_HOURS, dal primo messaggio rimasto senza risposta
      (o dall'accettazione, se non ha ancora scritto nessuno); "from" dice da quando.
      Proporre o disdire un incontro vale come una risposta; chiedere altri orari vale come un messaggio;
    - "free": nessuno dei casi qui sopra. L'app non lo propone, lascia solo la possibilità.
    """
    st = request_status(s.match)
    if st not in ("pending", "accepted"):
        return None
    psy = await find_psychologist(db, s.match.chosen_id)
    if not psy or not psy.get("albo_verified"):
        return {"reason": "unavailable", "from": None}
    if st == "accepted" and s.booking and s.booking.free_to_change:
        return {"reason": "cancelled", "from": None}
    free = {"reason": "free", "from": None}
    if st == "pending" or has_meeting(s):
        return free
    b = s.booking
    q = {"session_id": s.id, "psy_id": s.match.chosen_id}
    msg = await db.messages.find_one({**q, "sender": "psy"}, {"created_at": 1}, sort=[("created_at", -1)])
    replies = [msg["created_at"]] if msg else []
    if b:
        replies.append(b.psy_active_at)
        if b.status == "booked":  # l'incontro c'è stato: si riparte da lì
            replies.append(booking_end(b).isoformat())
    last = max(replies, default=None)
    waiting = await db.messages.find_one(
        {**q, "sender": "person", **({"created_at": {"$gt": last}} if last else {})},
        {"created_at": 1},
        sort=[("created_at", 1)],
    )
    asks = [waiting["created_at"]] if waiting else []
    if b and b.status == "asked" and b.updated_at > last:
        asks.append(b.updated_at)
    since = min(asks) if asks else (None if last else s.match.responded_at)
    if not since:
        return free
    when = datetime.fromisoformat(since) + timedelta(hours=REQUEST_HOURS)
    return {"reason": "no_reply", "from": when.isoformat()} if when <= datetime.now(timezone.utc) else free


def is_priority(s: "Session") -> bool:
    """Priorità: è scattato il controllo del pericolo, la persona ha risposto "Sì" alla domanda per tutti, oppure l'IA ha segnalato un rischio."""
    if s.risk_flags or (s.safety and s.safety.answer == "yes"):
        return True
    r = s.analysis.result if s.analysis and s.analysis.status == "done" else None
    return bool(r and r.risk_level != "nessuno")


def emergency_due(s: "Session") -> bool:
    """La persona deve ancora vedere i numeri di emergenza?

    Sì se c'è un pericolo (parole chiave, risposta "Sì" o nessuna risposta alla domanda per tutti, oppure
    notato solo dall'IA) e nessuna schermata è stata chiusa dopo. Così i numeri tornano anche se l'app si è chiusa prima di vederli.
    Alla persona non diciamo mai che cosa ha notato l'IA: mostriamo solo i numeri.
    """
    seen = max((e.at for e in s.emergency_events), default="")
    triggers = [f.detected_at for f in s.risk_flags]
    if s.safety and s.safety.answer != "no":
        triggers.append(s.safety.at)
    if triggers:
        return max(triggers) > seen
    return is_priority(s) and not seen


def safety_due(s: "Session") -> bool:
    """La domanda per tutti: dopo il racconto e prima che arrivi a uno psicologo."""
    return s.status == "recorded" and not s.safety and can_choose_again(s.match)


class ChooseIn(BaseModel):
    psychologist_id: str = Field(min_length=1, max_length=64)


Session.model_rebuild()  # risolve i riferimenti in avanti (RiskFlag, Review, Choices…)


class EmergencyIn(BaseModel):
    choice: Literal["continue", "stop"]
    at_s: float = Field(ge=0, le=MAX_STORY_S + 5)
    moment: Literal["story", "review", "analysis", "question"] = "story"


class ReviewPartIn(BaseModel):
    text: Optional[str] = Field(default=None, max_length=2000)
    excluded: Optional[bool] = None


class SessionCreate(BaseModel):
    mode: Literal["audio", "text"]


class TextPartIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    start_s: float = Field(ge=0, le=MAX_STORY_S)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def resume_step(s: Session) -> str:
    """A che punto è il racconto: "Riprendi da dove eri" porta lì."""
    if s.status == "draft":
        return "write" if s.mode == "text" else "record"
    if not s.review:
        return "sent"
    if s.choices:
        return "match"
    # Finché l'analisi non è pronta si resta su Rileggi: lì si aspetta o si riprova
    return "choices" if s.review.confirmed_at and s.analysis and s.analysis.status == "done" else "review"


def session_public(s: Session) -> dict:
    return {
        "id": s.id,
        "mode": s.mode,
        "status": s.status,
        "created_at": s.created_at,
        "finished_at": s.finished_at,
        "text_parts": [p.model_dump() for p in s.text_parts],
        "audio": (
            {"duration_s": s.audio.duration_s, "size": s.audio.size, "mime": s.audio.mime, "uploaded_at": s.audio.uploaded_at,
             "deleted_at": s.audio.deleted_at}
            if s.audio
            else None
        ),
        "transcript": (
            {
                "status": s.transcript.status,
                "parts": [p.model_dump() for p in s.transcript.parts],
            }
            if s.transcript
            else None
        ),
        "risk": {"detected": bool(s.risk_flags), "emergency_due": emergency_due(s), "question_due": safety_due(s)},
        "analysis": analysis_public(s.analysis),
        "choices": s.choices.model_dump() if s.choices else None,
        "match": (
            {
                "proposals": [
                    {"psychologist": p.psychologist, "shared_themes": p.shared_themes, "reasons": p.reasons, "hours_rank": p.hours_rank}
                    for p in s.match.proposals
                ],
                "chosen_id": s.match.chosen_id,
                "chosen_at": s.match.chosen_at,
                "status": request_status(s.match),
                "expires_at": s.match.expires_at,
                "responded_at": s.match.responded_at,
                "ended_at": s.match.ended_at,
                "ended_by": s.match.ended_by,
                "tried_ids": s.tried_ids,
            }
            if s.match
            else None
        ),
        "review": (
            {
                "parts": [p.model_dump() for p in s.review.parts],
                "confirmed_at": s.review.confirmed_at,
            }
            if s.review
            else None
        ),
        # Step 12: quando si cancella tutto se nessuno psicologo accetta (None = non si cancella)
        "delete_at": story_delete_at(s),
    }


def analysis_public(a: Optional[Analysis]) -> Optional[dict]:
    """Alla persona mostriamo solo temi e preferenze (Step 6). Sintesi, rischio e domande sono per lo psicologo."""
    if not a:
        return None
    out: dict = {"status": a.status, "themes": [], "preferences": None}
    if a.status == "done" and a.result:
        r = a.result
        out["themes"] = [t.text for t in r.themes if t.found]
        out["preferences"] = {
            "mode": r.preferences.mode.text if r.preferences.mode else None,
            "city": r.preferences.city.text if r.preferences.city else None,
            "max_budget_eur": r.preferences.max_budget_eur,
            "about_psychologist": [c.text for c in r.preferences.about_psychologist if c.found],
        }
    return out


def risk_flags_for(source: str, parts) -> List[dict]:
    flags = []
    for p in parts:
        cats = detect_risk(p.text)
        if cats:
            flags.append(RiskFlag(source=source, idx=p.idx, start_s=p.start_s, categories=[seal(c) for c in cats], detected_at=now_iso()).model_dump())
    return flags


def source_parts(s: Session):
    """Le parti da rileggere: quelle scritte, oppure la trascrizione finita. None se non ancora pronte."""
    if s.status != "recorded":
        return None
    if s.mode == "text":
        return s.text_parts
    if s.transcript and s.transcript.status == "done":
        return s.transcript.parts
    return None


def build_router(db, current_person) -> APIRouter:
    router = APIRouter()
    fernet = Fernet(os.environ["AUDIO_ENC_KEY"].encode())
    bucket = AsyncGridFSBucket(db, bucket_name="audio")

    async def consenting_person(person: Annotated[Person, Depends(current_person)]) -> Person:
        if not person.consent:
            raise HTTPException(403, "Prima devi firmare il consenso")
        return person

    async def own_session(session_id: str, person: Person) -> Session:
        doc = None
        if ObjectId.is_valid(session_id):
            doc = await db.sessions.find_one({"_id": ObjectId(session_id), "person_id": person.id})
        if not doc:
            raise HTTPException(404, "Racconto non trovato")
        return Session.from_mongo(doc)

    def require_draft(s: Session, mode: str):
        if s.status != "draft":
            raise HTTPException(409, "Il racconto è già stato inviato")
        if s.mode != mode:
            raise HTTPException(409, "Modalità del racconto diversa")

    @router.post("/sessions")
    async def create_session(data: SessionCreate, person: Annotated[Person, Depends(consenting_person)]):
        for _ in range(2):
            doc = await db.sessions.find_one({"person_id": person.id}, sort=[("created_at", -1)])
            if doc:
                s = Session.from_mongo(doc)
                if s.status == "recorded":
                    raise HTTPException(409, "Hai già inviato il tuo racconto")
                if s.mode != data.mode:
                    # Si cambia modalità solo finché non c'è nessuna parte scritta
                    res = await db.sessions.update_one(
                        {"_id": ObjectId(s.id), "status": "draft", "text_parts": {"$size": 0}},
                        {"$set": {"mode": data.mode}},
                    )
                    if res.modified_count != 1:
                        raise HTTPException(409, "Hai già iniziato a scrivere: continua per iscritto")
                    s.mode = data.mode
                return session_public(s)
            s = Session(person_id=person.id, mode=data.mode, created_at=now_iso())
            try:
                res = await db.sessions.insert_one(s.to_mongo())
            except DuplicateKeyError:
                continue  # un'altra richiesta ha appena creato la bozza: la rileggiamo
            s.id = str(res.inserted_id)
            return session_public(s)
        raise HTTPException(409, "Riprova tra un attimo")

    @router.get("/sessions/current")
    async def current_session(person: Annotated[Person, Depends(consenting_person)]):
        doc = await db.sessions.find_one({"person_id": person.id}, sort=[("created_at", -1)])
        return session_public(Session.from_mongo(doc)) if doc else None

    @router.post("/sessions/{session_id}/text-parts")
    async def add_text_part(session_id: str, data: TextPartIn, person: Annotated[Person, Depends(consenting_person)]):
        s = await own_session(session_id, person)
        require_draft(s, "text")
        text = data.text.strip()
        if not text:
            raise HTTPException(400, "La parte è vuota")
        if len(s.text_parts) >= 200:
            raise HTTPException(400, "Hai raggiunto il numero massimo di parti")
        last = s.text_parts[-1].start_s if s.text_parts else 0
        part = TextPart(idx=len(s.text_parts), start_s=max(data.start_s, last), text=text, created_at=now_iso())
        # Testo e segnale di pericolo in un'unica scrittura: il segnale non si può perdere a metà
        flags = risk_flags_for("text", [part])
        push: dict = {"text_parts": {**part.model_dump(), "text": seal(part.text)}}
        if flags:
            push["risk_flags"] = {"$each": flags}
        res = await db.sessions.update_one(
            {"_id": ObjectId(s.id), "status": "draft", "text_parts": {"$size": len(s.text_parts)}}, {"$push": push}
        )
        if res.modified_count != 1:
            raise HTTPException(409, "Parte non salvata, riprova")
        return {**part.model_dump(), "risk": bool(flags)}

    @router.post("/sessions/{session_id}/finish")
    async def finish_text(session_id: str, person: Annotated[Person, Depends(consenting_person)]):
        s = await own_session(session_id, person)
        require_draft(s, "text")
        if not s.text_parts:
            raise HTTPException(400, "Scrivi almeno una parte del racconto")
        ts = now_iso()
        res = await db.sessions.update_one(
            {"_id": ObjectId(s.id), "status": "draft"}, {"$set": {"status": "recorded", "finished_at": ts}}
        )
        if res.modified_count != 1:
            raise HTTPException(409, "Il racconto è già stato inviato")
        s.status, s.finished_at = "recorded", ts
        return session_public(s)

    @router.post("/sessions/{session_id}/audio")
    async def upload_audio(
        session_id: str,
        background: BackgroundTasks,
        person: Annotated[Person, Depends(consenting_person)],
        file: UploadFile = File(...),
        duration_s: float = Form(...),
    ):
        s = await own_session(session_id, person)
        require_draft(s, "audio")
        if duration_s <= 0 or duration_s > MAX_STORY_S + 5:
            raise HTTPException(400, "Durata della registrazione non valida")
        raw = await file.read(MAX_AUDIO_BYTES + 1)
        if not raw:
            raise HTTPException(400, "Registrazione vuota")
        if len(raw) > MAX_AUDIO_BYTES:
            raise HTTPException(413, "Registrazione troppo grande")
        mime = file.content_type or "application/octet-stream"
        file_id = await bucket.upload_from_stream(
            f"{s.id}.enc", fernet.encrypt(raw), metadata={"session_id": s.id, "mime": mime}
        )
        audio = AudioMeta(
            file_id=str(file_id), mime=mime, size=len(raw), duration_s=min(duration_s, MAX_STORY_S), uploaded_at=now_iso()
        )
        res = await db.sessions.update_one(
            {"_id": ObjectId(s.id), "status": "draft"},
            {"$set": {"audio": audio.model_dump(), "status": "recorded", "finished_at": audio.uploaded_at}},
        )
        if res.modified_count != 1:
            await bucket.delete(file_id)  # never leave an orphan file
            raise HTTPException(409, "Il racconto è già stato inviato")
        s.audio, s.status, s.finished_at = audio, "recorded", audio.uploaded_at
        # Step 3: la trascrizione parte subito, dopo aver risposto all'app
        s = await start_transcription(s, background)
        return session_public(s)

    async def run_transcription(session_id: str) -> None:
        """Decifra l'audio in memoria, lo manda al fornitore e salva le parti. Mai lasciare 'pending' per sempre."""
        doc = await db.sessions.find_one({"_id": ObjectId(session_id)})
        if not doc:
            return
        s = Session.from_mongo(doc)
        try:
            if not s.audio or not s.audio.file_id:
                raise TranscriptionError("L'audio è già stato cancellato")
            stream = await bucket.open_download_stream(ObjectId(s.audio.file_id))
            raw = fernet.decrypt(await stream.read())
            model, segments = await transcribe(raw, s.audio.mime, s.audio.duration_s)
            parts = split_into_parts(segments)
            if not parts:
                raise TranscriptionError("Trascrizione vuota")
            update = {
                "transcript.status": "done",
                "transcript.model": model,
                "transcript.parts": [{**p.model_dump(), "text": seal(p.text)} for p in parts],
                "transcript.error": None,
                "transcript.finished_at": t_now(),
            }
        except Exception as exc:  # noqa: BLE001 - qualsiasi errore va salvato, non perso
            logger.error("Trascrizione %s fallita: %s", session_id, exc)
            update = {"transcript.status": "error", "transcript.error": str(exc)[:500], "transcript.finished_at": t_now()}
        ops = {"$set": update}
        if update["transcript.status"] == "done":
            flags = risk_flags_for("transcript", parts)
            if flags:
                ops["$push"] = {"risk_flags": {"$each": flags}}
        await db.sessions.update_one({"_id": ObjectId(session_id), "transcript.status": "pending"}, ops)

    async def start_ai_job(s: Session, field: str, query: dict, job: BaseModel, busy: str, waiting: str) -> None:
        """Segna un lavoro dell'IA come iniziato, una volta sola e senza superare il tetto dei tentativi.

        "ai_tries" tiene le date degli ultimi AI_TRIES tentativi: se ci sono tutte e la più vecchia è recente, si aspetta."""
        ts = now_iso()
        limit = (datetime.now(timezone.utc) - timedelta(hours=AI_TRIES_HOURS)).isoformat()
        tries = f"ai_tries.{field}"
        open_ = {"_id": ObjectId(s.id), **query}
        free = {"$or": [{f"{tries}.{AI_TRIES - 1}": {"$exists": False}}, {f"{tries}.0": {"$lt": limit}}]}
        res = await db.sessions.update_one(
            {"$and": [open_, free]},
            {"$set": {field: job.model_dump()}, "$push": {tries: {"$each": [ts], "$slice": -AI_TRIES}}},
        )
        if res.modified_count == 1:
            return
        if await db.sessions.find_one(open_, {"_id": 1}):
            raise HTTPException(429, waiting)
        raise HTTPException(409, busy)

    async def start_transcription(s: Session, background: BackgroundTasks) -> Session:
        """Segna il racconto come 'in trascrizione' (una volta sola) e avvia il lavoro dopo la risposta."""
        stale = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
        transcript = Transcript(status="pending", provider=provider_name(), requested_at=t_now())
        await start_ai_job(
            s,
            "transcript",
            {
                "status": "recorded",
                "mode": "audio",
                "$or": [
                    {"transcript": None},
                    {"transcript.status": "error"},
                    # un lavoro rimasto a metà (es. server riavviato) si può rilanciare dopo 15 minuti
                    {"transcript.status": "pending", "transcript.requested_at": {"$lt": stale}},
                ],
            },
            transcript,
            busy="La trascrizione è già in corso o completata",
            waiting="Per ora la trascrizione non riesce. La tua registrazione è al sicuro: riprova domani.",
        )
        background.add_task(run_transcription, s.id)
        s.transcript = transcript
        return s

    @router.post("/sessions/{session_id}/transcribe")
    async def retry_transcription(
        session_id: str, background: BackgroundTasks, person: Annotated[Person, Depends(consenting_person)]
    ):
        s = await own_session(session_id, person)
        if s.mode != "audio" or s.status != "recorded":
            raise HTTPException(409, "C'è da trascrivere solo un racconto audio già inviato")
        return session_public(await start_transcription(s, background))

    # ---------- Emergenza ----------
    @router.post("/sessions/{session_id}/emergency")
    async def record_emergency(session_id: str, data: EmergencyIn, person: Annotated[Person, Depends(consenting_person)]):
        """Salva la scelta della persona sulla schermata di emergenza e il minuto in cui è comparsa."""
        s = await own_session(session_id, person)
        event = EmergencyEvent(choice=data.choice, at_s=data.at_s, moment=data.moment, at=now_iso())
        await db.sessions.update_one({"_id": ObjectId(s.id)}, {"$push": {"emergency_events": event.model_dump()}})
        return {"ok": True}

    @router.post("/sessions/{session_id}/safety")
    async def answer_safety(session_id: str, data: SafetyIn, person: Annotated[Person, Depends(consenting_person)]):
        """La risposta alla domanda per tutti. Vale la prima: un secondo invio non la cambia."""
        s = await own_session(session_id, person)
        if s.status != "recorded":
            raise HTTPException(409, "Prima termina il racconto")
        await db.sessions.update_one(
            {"_id": ObjectId(s.id), "safety": None}, {"$set": {"safety": {"answer": seal(data.answer), "at": now_iso()}}}
        )
        return session_public(await own_session(session_id, person))

    # ---------- Step 4: Rileggi ----------
    async def reviewable(session_id: str, person: Person) -> Session:
        s = await own_session(session_id, person)
        if not s.review:
            raise HTTPException(409, "Prima apri la rilettura")
        if s.review.confirmed_at:
            raise HTTPException(409, "Hai già confermato il racconto")
        return s

    @router.post("/sessions/{session_id}/review")
    async def open_review(session_id: str, person: Annotated[Person, Depends(consenting_person)]):
        """Prepara la rilettura dalle parti originali (una volta sola) e la restituisce."""
        s = await own_session(session_id, person)
        if s.review:
            return session_public(s)
        parts = source_parts(s)
        if parts is None:
            raise HTTPException(409, "Il racconto non è ancora pronto da rileggere")
        review = Review(
            parts=[ReviewPart(idx=p.idx, start_s=p.start_s, original=p.text, text=p.text) for p in parts],
            created_at=now_iso(),
        )
        await db.sessions.update_one({"_id": ObjectId(s.id), "review": None}, {"$set": {"review": sealed_review(review)}})
        doc = await db.sessions.find_one({"_id": ObjectId(s.id)})
        return session_public(Session.from_mongo(doc))

    @router.patch("/sessions/{session_id}/review/parts/{idx}")
    async def edit_review_part(
        session_id: str, idx: int, data: ReviewPartIn, person: Annotated[Person, Depends(consenting_person)]
    ):
        s = await reviewable(session_id, person)
        pos = next((i for i, p in enumerate(s.review.parts) if p.idx == idx), None)
        if pos is None:
            raise HTTPException(404, "Parte non trovata")
        update = {}
        flags: List[dict] = []
        if data.text is not None:
            text = " ".join(data.text.split())
            if not text:
                raise HTTPException(400, "Il testo non può essere vuoto: per toglierla usa \"Togli\"")
            update[f"review.parts.{pos}.text"] = seal(text)
            # Anche il testo corretto passa dal controllo; solo il pericolo nuovo riapre la schermata
            old = s.review.parts[pos]
            new = set(detect_risk(text)) - set(detect_risk(old.text)) - set(detect_risk(old.original))
            if new:
                flags = [RiskFlag(source="review", idx=idx, start_s=old.start_s, categories=[seal(c) for c in sorted(new)], detected_at=now_iso()).model_dump()]
        if data.excluded is not None:
            update[f"review.parts.{pos}.excluded"] = data.excluded
        if not update:
            raise HTTPException(400, "Niente da modificare")
        ops: dict = {"$set": update}
        if flags:
            ops["$push"] = {"risk_flags": {"$each": flags}}
        res = await db.sessions.update_one({"_id": ObjectId(s.id), "review.confirmed_at": None}, ops)
        if res.modified_count != 1 and res.matched_count != 1:
            raise HTTPException(409, "Hai già confermato il racconto")
        doc = await db.sessions.find_one({"_id": ObjectId(s.id)}, {"review.parts": 1})
        part = doc["review"]["parts"][pos]
        return {**part, "original": unseal(part["original"]), "text": unseal(part["text"]), "risk": bool(flags)}

    @router.post("/sessions/{session_id}/review/confirm")
    async def confirm_review(
        session_id: str, background: BackgroundTasks, person: Annotated[Person, Depends(consenting_person)]
    ):
        s = await reviewable(session_id, person)
        if all(p.excluded for p in s.review.parts):
            raise HTTPException(400, "Lascia almeno una parte del racconto")
        ts = now_iso()
        res = await db.sessions.update_one(
            {"_id": ObjectId(s.id), "review.confirmed_at": None}, {"$set": {"review.confirmed_at": ts}}
        )
        if res.modified_count != 1:
            raise HTTPException(409, "Hai già confermato il racconto")
        s.review.confirmed_at = ts
        # Step 12: l'audio serviva solo per la trascrizione: lo cancelliamo subito (controllo notturno come rete di sicurezza)
        if s.audio and s.audio.file_id:
            s.audio = await drop_audio(db, s)
        # Step 5: l'analisi IA parte subito dopo la conferma
        s = await start_analysis(s, background)
        return session_public(s)

    # ---------- Step 5: analisi IA ----------
    async def run_analysis(session_id: str) -> None:
        doc = await db.sessions.find_one({"_id": ObjectId(session_id)})
        if not doc:
            return
        s = Session.from_mongo(doc)
        kept = [{"idx": p.idx, "start_s": p.start_s, "text": p.text} for p in s.review.parts if not p.excluded]
        try:
            model, raw = await call_model(kept)
            result = verify(raw, kept, keyword_risk=bool(s.risk_flags))
            update = {
                "analysis.status": "done",
                "analysis.model": model,
                "analysis.result": seal_obj(result.model_dump()),
                "analysis.error": None,
                "analysis.finished_at": now_iso(),
            }
        except Exception as exc:  # noqa: BLE001 - l'errore va salvato, mai lasciare 'pending'
            logger.error("Analisi %s fallita: %s", session_id, exc)
            update = {"analysis.status": "error", "analysis.error": str(exc)[:500], "analysis.finished_at": now_iso()}
        await db.sessions.update_one({"_id": ObjectId(session_id), "analysis.status": "pending"}, {"$set": update})

    async def start_analysis(s: Session, background: BackgroundTasks) -> Session:
        stale = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
        analysis = Analysis(status="pending", provider=analysis_provider(), requested_at=now_iso())
        await start_ai_job(
            s,
            "analysis",
            {
                "review.confirmed_at": {"$ne": None},
                "$or": [
                    {"analysis": None},
                    {"analysis.status": "error"},
                    {"analysis.status": "pending", "analysis.requested_at": {"$lt": stale}},
                ],
            },
            analysis,
            busy="L'analisi è già in corso o completata",
            waiting="Per ora la sintesi non riesce. Il tuo racconto è al sicuro: riprova domani.",
        )
        background.add_task(run_analysis, s.id)
        s.analysis = analysis
        return s

    @router.post("/sessions/{session_id}/analyze")
    async def retry_analysis(session_id: str, background: BackgroundTasks, person: Annotated[Person, Depends(consenting_person)]):
        s = await own_session(session_id, person)
        if not s.review or not s.review.confirmed_at:
            raise HTTPException(409, "Prima conferma il racconto in \"Rileggi\"")
        return session_public(await start_analysis(s, background))

    # ---------- Step 6: conferma di temi e preferenze ----------
    @router.get("/themes")
    async def themes_list():
        return {"themes": THEMES, "groups": THEME_GROUPS, "modes": MODES}

    @router.put("/sessions/{session_id}/choices")
    async def save_choices(session_id: str, data: ChoicesIn, person: Annotated[Person, Depends(consenting_person)]):
        s = await own_session(session_id, person)
        if not s.review or not s.review.confirmed_at:
            raise HTTPException(409, "Prima conferma il racconto in \"Rileggi\"")
        if not can_choose_again(s.match):
            raise HTTPException(409, "Hai già scelto lo psicologo")
        prev = s.match.chosen_id if s.match else None
        themes = []
        for t in data.themes:
            t = t.strip().lower()
            if t not in THEMES:
                raise HTTPException(400, f"Tema sconosciuto: {t}")
            if t not in themes:
                themes.append(t)
        city = " ".join((data.city or "").split()) or None
        if data.mode == "di persona" and not city:
            raise HTTPException(400, "Indica la città per gli incontri di persona")
        choices = Choices(
            themes=themes,
            mode=data.mode,
            city=city if data.mode != "online" else None,
            max_budget_eur=data.max_budget_eur,
            gender=data.gender,
            hours=merged(data.hours),
            confirmed_at=now_iso(),
        )
        # Le scelte sono cambiate: la proposta vecchia non vale più.
        # Chi ha già rifiutato o non ha risposto non viene riproposto.
        update: dict = {"$set": {**seal_session_doc({"choices": choices.model_dump()}), "match": None}}
        if prev:
            update["$addToSet"] = {"tried_ids": prev}
        res = await db.sessions.update_one({"_id": ObjectId(s.id), "match.chosen_id": prev}, update)
        if res.matched_count == 0:
            raise HTTPException(409, "La situazione è cambiata: ricarica")
        if prev and prev not in s.tried_ids:
            s.tried_ids.append(prev)
        s.choices = choices
        s.match = None
        return session_public(s)

    # ---------- Step 7: scelta dello psicologo ----------
    @router.post("/sessions/{session_id}/match")
    async def make_match(session_id: str, person: Annotated[Person, Depends(consenting_person)]):
        s = await own_session(session_id, person)
        if not s.choices:
            raise HTTPException(409, "Prima conferma temi e preferenze")
        if s.match and s.match.chosen_id:
            return session_public(s)  # la scelta è fatta: non si ricalcola
        psychologists = [
            p
            for p in [Psychologist.from_mongo(d) async for d in db.psychologists.find({"active": True, "albo_verified": True})]
            if p.id not in s.tried_ids
        ]
        by_id = {p.id: p for p in psychologists}
        proposals = [
            MatchProposal(**pr.model_dump(), psychologist=psychologist_public(by_id[pr.psychologist_id]))
            for pr in rank(s.choices, psychologists)
        ]
        match = Match(proposals=proposals, created_at=now_iso())
        res = await db.sessions.update_one(
            {"_id": ObjectId(s.id), "match.chosen_id": {"$in": [None]}}, {"$set": seal_session_doc({"match": match.model_dump()})}
        )
        if res.matched_count == 0:  # scelta fatta nel frattempo da un'altra richiesta
            return session_public(await own_session(session_id, person))
        s.match = match
        return session_public(s)

    @router.post("/sessions/{session_id}/match/choose")
    async def choose(session_id: str, data: ChooseIn, person: Annotated[Person, Depends(consenting_person)]):
        s = await own_session(session_id, person)
        if not s.match:
            raise HTTPException(409, "Prima chiedi la proposta")
        if not can_choose_again(s.match):
            raise HTTPException(409, "Hai già scelto lo psicologo")
        if not s.safety:
            raise HTTPException(409, "Prima di inviare la richiesta rispondi alla domanda che facciamo a tutti")
        prev = s.match.chosen_id
        if data.psychologist_id not in {p.psychologist_id for p in s.match.proposals}:
            raise HTTPException(400, "Puoi scegliere solo tra gli psicologi proposti")
        if data.psychologist_id == prev or data.psychologist_id in s.tried_ids:
            raise HTTPException(409, "Questo professionista non è disponibile: scegli un'altra opzione")
        pid = data.psychologist_id
        psy = await find_psychologist(db, pid)
        if not psy or not psy.get("active") or not psy.get("albo_verified"):
            raise HTTPException(409, "Questo professionista non è più disponibile: scegli un'altra opzione")
        now = datetime.now(timezone.utc)
        new = {
            "match.chosen_id": pid,
            "match.chosen_at": now.isoformat(),
            "match.status": "pending",
            "match.expires_at": (now + timedelta(hours=REQUEST_HOURS)).isoformat(),
            "match.responded_at": None,
            # Si riparte da zero: i dati personali condivisi con lo psicologo di prima non passano a quello nuovo
            "match.ended_at": None,
            "match.ended_by": None,
            "match.identity_shared_at": None,
            "match.person_read_at": None,
            "match.psy_read_at": None,
        }
        update: dict = {"$set": new}
        if prev:
            update["$addToSet"] = {"tried_ids": prev}
        # Stesso stato letto prima: evita due scelte in contemporanea
        res = await db.sessions.update_one(
            {"_id": ObjectId(s.id), "match.chosen_id": prev, "match.created_at": s.match.created_at,
             "match.status": s.match.status},
            update,
        )
        if res.matched_count == 0:
            raise HTTPException(409, "La proposta è cambiata o hai già scelto: ricarica")
        notify_later(db, "psy", pid, "psy_new_request")
        return session_public(await own_session(session_id, person))

    @router.get("/sessions/{session_id}/match/change")
    async def can_change(session_id: str, person: Annotated[Person, Depends(consenting_person)]):
        """Perché si può scegliere un altro psicologo. Vedi change_option."""
        return {"change": await change_option(db, await own_session(session_id, person))}

    @router.post("/sessions/{session_id}/match/change")
    async def change(session_id: str, person: Annotated[Person, Depends(consenting_person)]):
        """La persona chiude la richiesta, in ogni momento e senza dire perché: lo psicologo non vede più niente e la loro chat si cancella.

        Un incontro in programma salta con la richiesta, e lo psicologo lo viene a sapere.
        Il solo consenso già firmato gli resta da scaricare per qualche settimana (handover.py)."""
        s = await own_session(session_id, person)
        if request_status(s.match) not in ("pending", "accepted"):
            raise HTTPException(409, "Non c'è una richiesta aperta: puoi già scegliere un altro psicologo")
        old = s.match.chosen_id
        before = await db.sessions.find_one_and_update(
            {"_id": ObjectId(s.id), "match.chosen_id": old, "match.chosen_at": s.match.chosen_at, "match.status": s.match.status},
            {
                "$set": {"match.status": "ended", "match.ended_at": now_iso(), "match.ended_by": "person"},
                "$addToSet": {"tried_ids": old},
                "$unset": {"clinical_consent": "", "booking": ""},
            },
        )  # restituisce il documento com'era un attimo prima
        if not before:
            raise HTTPException(409, "La situazione è cambiata: ricarica")
        kept = await keep_signed_consent(db, before)  # ha già il suo avviso
        if has_meeting(Session.from_mongo(before)):
            notify_later(db, "psy", old, "psy_booking_gone")
        elif not kept:
            notify_later(db, "psy", old, "psy_request_closed")
        await db.messages.delete_many({"session_id": s.id, "psy_id": old})
        return session_public(await own_session(session_id, person))

    return router


STORY_DAYS = 30  # senza psicologo che accetta, dopo 30 giorni si cancella il racconto (l'account resta)
GRACE_DAYS = 7  # dopo un rifiuto o una scadenza, almeno 7 giorni per scegliere ancora


def story_delete_at(s: Session) -> Optional[str]:
    """Data di cancellazione del racconto non accettato. None se c'è una richiesta in attesa o accettata."""
    st = request_status(s.match)
    if st in ("pending", "accepted"):
        return None
    when = datetime.fromisoformat(s.created_at) + timedelta(days=STORY_DAYS)
    m = s.match
    end = None
    if m and m.chosen_id:
        end = m.expires_at if st == "expired" else (m.ended_at or m.responded_at)
    if end:
        when = max(when, datetime.fromisoformat(end) + timedelta(days=GRACE_DAYS))
    return when.isoformat()


async def delete_audio_file(db, file_id: str) -> None:
    """Cancellazione reale del file cifrato dall'archivio. Un file già cancellato non è un errore."""
    try:
        await AsyncGridFSBucket(db, bucket_name="audio").delete(ObjectId(file_id))
    except NoFile:
        pass


async def drop_audio(db, s: Session) -> Optional[AudioMeta]:
    """Cancella il file audio e lo segna nel racconto (restano solo durata e data)."""
    await delete_audio_file(db, s.audio.file_id)
    ts = now_iso()
    await db.sessions.update_one(
        {"_id": ObjectId(s.id), "audio.file_id": s.audio.file_id},
        {"$set": {"audio.file_id": None, "audio.deleted_at": ts}},
    )
    return s.audio.model_copy(update={"file_id": None, "deleted_at": ts})
