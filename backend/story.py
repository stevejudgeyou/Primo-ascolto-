"""Step 2: il racconto (audio o scritto). Audio cifrato (Fernet) in GridFS: si può cancellare davvero."""
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Annotated, List, Literal, Optional

from bson import ObjectId
from cryptography.fernet import Fernet
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from gridfs import AsyncGridFSBucket
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from models import BaseDocument, Person
from transcription import Transcript, TranscriptionError, now_iso as t_now, provider_name, split_into_parts, transcribe

logger = logging.getLogger(__name__)

MAX_STORY_S = 15 * 60
MAX_AUDIO_BYTES = 60 * 1024 * 1024


class TextPart(BaseModel):
    idx: int
    start_s: float
    text: str
    created_at: str


class AudioMeta(BaseModel):
    file_id: str
    mime: str
    size: int
    duration_s: float
    encrypted: bool = True
    uploaded_at: str


class Session(BaseDocument):
    person_id: str
    mode: Literal["audio", "text"]
    status: Literal["draft", "recorded"] = "draft"
    created_at: str
    finished_at: Optional[str] = None
    text_parts: List[TextPart] = []
    audio: Optional[AudioMeta] = None
    transcript: Optional[Transcript] = None


class SessionCreate(BaseModel):
    mode: Literal["audio", "text"]


class TextPartIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    start_s: float = Field(ge=0, le=MAX_STORY_S)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def session_public(s: Session) -> dict:
    return {
        "id": s.id,
        "mode": s.mode,
        "status": s.status,
        "created_at": s.created_at,
        "finished_at": s.finished_at,
        "text_parts": [p.model_dump() for p in s.text_parts],
        "audio": (
            {"duration_s": s.audio.duration_s, "size": s.audio.size, "mime": s.audio.mime, "uploaded_at": s.audio.uploaded_at}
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
    }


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
        res = await db.sessions.update_one(
            {"_id": ObjectId(s.id), "status": "draft", "text_parts": {"$size": len(s.text_parts)}},
            {"$push": {"text_parts": part.model_dump()}},
        )
        if res.modified_count != 1:
            raise HTTPException(409, "Parte non salvata, riprova")
        return part.model_dump()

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
            stream = await bucket.open_download_stream(ObjectId(s.audio.file_id))
            raw = fernet.decrypt(await stream.read())
            model, segments = await transcribe(raw, s.audio.mime, s.audio.duration_s)
            parts = split_into_parts(segments)
            if not parts:
                raise TranscriptionError("Trascrizione vuota")
            update = {
                "transcript.status": "done",
                "transcript.model": model,
                "transcript.parts": [p.model_dump() for p in parts],
                "transcript.error": None,
                "transcript.finished_at": t_now(),
            }
        except Exception as exc:  # noqa: BLE001 - qualsiasi errore va salvato, non perso
            logger.error("Trascrizione %s fallita: %s", session_id, exc)
            update = {"transcript.status": "error", "transcript.error": str(exc)[:500], "transcript.finished_at": t_now()}
        await db.sessions.update_one({"_id": ObjectId(session_id), "transcript.status": "pending"}, {"$set": update})

    async def start_transcription(s: Session, background: BackgroundTasks) -> Session:
        """Segna il racconto come 'in trascrizione' (una volta sola) e avvia il lavoro dopo la risposta."""
        stale = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
        transcript = Transcript(status="pending", provider=provider_name(), requested_at=t_now())
        res = await db.sessions.update_one(
            {
                "_id": ObjectId(s.id),
                "status": "recorded",
                "mode": "audio",
                "$or": [
                    {"transcript": None},
                    {"transcript.status": "error"},
                    # un lavoro rimasto a metà (es. server riavviato) si può rilanciare dopo 15 minuti
                    {"transcript.status": "pending", "transcript.requested_at": {"$lt": stale}},
                ],
            },
            {"$set": {"transcript": transcript.model_dump()}},
        )
        if res.modified_count != 1:
            raise HTTPException(409, "La trascrizione è già in corso o completata")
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

    return router


async def delete_audio_file(db, file_id: str) -> None:
    """Cancellazione reale del file cifrato dall'archivio (usata dalla conservazione, Step 12)."""
    await AsyncGridFSBucket(db, bucket_name="audio").delete(ObjectId(file_id))
