import asyncio
import contextlib
import hashlib
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, List, Optional

import jwt
from bson import ObjectId
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, AsyncMongoClient, IndexModel, ReturnDocument
from starlette.middleware.cors import CORSMiddleware

from consent_text import CONSENT_TEXT, CONSENT_VERSION
from demo import demo_mode, prepare_env, seed_admin, web_dir
from matching import seed_demo, seed_demo_enabled
from datacrypt import seal_consent
from models import Consent, Person, Signature, same_name
from admin import build_router as build_admin_router
from booking import build_router as build_booking_router, summary as booking_summary
from chat import build_router as build_chat_router
from clinical_consent import build_router as build_clinical_consent_router
from psy import build_router as build_psy_router, psy_auth
from push import remove_token, save_token, valid_token
from ratelimit import per_ip
from recovery import fingerprint, new_code
from reminders import reminder_loop
from retention import delete_person, job_enabled, nightly
from settings import SECURITY_HEADERS, api_docs, check_settings
from story import Session, change_option, request_status, resume_step
from story import build_router as build_story_router
from supervision import build_router as build_supervision_router

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")
prepare_env()  # versione di prova online: controlli e chiavi (vedi demo.py)
check_settings()

client = AsyncMongoClient(os.environ["MONGO_URL"], tz_aware=True)
db = client[os.environ["DB_NAME"]]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALG = "HS256"
PERSON_TOKEN_DAYS = 365  # dall'ultima apertura dell'app: senza email né password, scaduto questo si rientra solo con il codice

INDEXES: dict[str, list[IndexModel]] = {
    "persons": [
        IndexModel([("created_at", ASCENDING)], name="created_at"),
        IndexModel([("recovery.hash", ASCENDING)], name="recovery_unique", unique=True,
                   partialFilterExpression={"recovery.hash": {"$type": "string"}}),
    ],
    "admins": [IndexModel([("email", ASCENDING)], name="email_unique", unique=True)],
    "messages": [IndexModel([("session_id", ASCENDING), ("created_at", ASCENDING)], name="session_created")],
    "supervision_requests": [
        IndexModel([("requester_id", ASCENDING), ("created_at", DESCENDING)], name="requester_created"),
        IndexModel([("supervisor_id", ASCENDING), ("created_at", DESCENDING)], name="supervisor_created"),
    ],
    "consent_handover": [
        IndexModel([("psy_id", ASCENDING), ("consent.text_sha256", ASCENDING)], name="psy_consent", unique=True),
    ],
    "supervision_messages": [
        IndexModel([("request_id", ASCENDING), ("created_at", ASCENDING)], name="request_created"),
        IndexModel([("group_id", ASCENDING), ("created_at", ASCENDING)], name="group_created"),
    ],
    "supervision_groups": [IndexModel([("status", ASCENDING), ("starts_at", ASCENDING)], name="status_starts")],
    "psychologists": [
        IndexModel([("email", ASCENDING)], name="email_unique", unique=True,
                   partialFilterExpression={"email": {"$type": "string"}}),
    ],
    "sessions": [
        IndexModel([("person_id", ASCENDING), ("created_at", DESCENDING)], name="person_created"),
        IndexModel([("match.chosen_id", ASCENDING)], name="match_chosen"),
        # Un solo racconto per persona: impedisce due bozze create in parallelo
        IndexModel([("person_id", ASCENDING)], name="one_story_per_person", unique=True),
    ],
}

logger = logging.getLogger(__name__)


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


# ---------- API schemas ----------
class PersonCreate(BaseModel):
    alias: str = Field(min_length=1, max_length=40)
    age_confirmed: bool


class DeleteIn(BaseModel):
    confirm: bool


class RecoverIn(BaseModel):
    code: str = Field(min_length=1, max_length=60)


class PushTokenIn(BaseModel):
    token: str = Field(min_length=1, max_length=200)


class ConsentIn(BaseModel):
    version: str
    signature: Signature


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def person_public(p: Person) -> dict:
    return {
        "id": p.id,
        "alias": p.alias,
        "age_confirmed_at": p.age_confirmed_at,
        "created_at": p.created_at,
        "consent": p.consent.model_dump() if p.consent else None,
        "recovery_code_at": p.recovery.created_at if p.recovery else None,  # quando l'ha creato, mai il codice
    }


bearer = HTTPBearer(auto_error=False)


def person_token(person_id: str, version: int = 0) -> str:
    return jwt.encode(
        {
            "sub": person_id,
            "role": "person",
            "tv": version,
            "iat": datetime.now(timezone.utc),
            "exp": datetime.now(timezone.utc) + timedelta(days=PERSON_TOKEN_DAYS),
        },
        JWT_SECRET,
        algorithm=JWT_ALG,
    )


async def current_person(
    creds: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)],
) -> Person:
    if not creds:
        raise HTTPException(401, "Sessione mancante")
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALG])
        if payload.get("role") != "person":
            raise ValueError
        person_id, version = ObjectId(payload["sub"]), payload.get("tv", 0)
    except Exception:
        raise HTTPException(401, "Sessione non valida") from None
    # Fuori dal try: se il database non risponde è un errore 500, non un 401,
    # perché con un 401 l'app dimentica l'accesso e la persona perderebbe il racconto
    doc = await db.persons.find_one({"_id": person_id})
    # Versione diversa: è rientrata da un altro telefono con il codice
    if not doc or doc.get("token_version", 0) != version:
        raise HTTPException(401, "Sessione non valida")
    # Ultimo utilizzo, per la cancellazione dopo 12 mesi (retention.py). Basta il giorno: una scrittura al giorno
    ts = now_iso()
    if (doc.get("last_seen_at") or "")[:10] != ts[:10]:
        await db.persons.update_one({"_id": person_id}, {"$set": {"last_seen_at": ts}, "$unset": {"unused_notice_at": ""}})
    return Person.from_mongo(doc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Gli indici vanno creati prima di servire richieste: quello unico protegge da doppioni
    await ensure_indexes()
    if seed_demo_enabled():
        await seed_demo(db)  # psicologi finti per provare l'app (Step 7)
    await seed_admin(db)  # solo nella versione di prova online
    # Step 12: controllo della conservazione dei dati, all'avvio e ogni notte
    # e avviso alla persona quando lo psicologo non risponde
    jobs = [asyncio.create_task(nightly(db)), asyncio.create_task(reminder_loop(db))] if job_enabled() else []
    yield
    for job in jobs:
        job.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await job
    await client.close()


app = FastAPI(title="AscoltaMente API", lifespan=lifespan, **api_docs())


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


api = APIRouter(prefix="/api")


@api.get("/")
async def root():
    return {"message": "AscoltaMente API"}


@api.get("/consent/current")
async def consent_current():
    return {"version": CONSENT_VERSION, "text": CONSENT_TEXT}


# Ogni account può far lavorare l'IA, che si paga: senza limite qualcuno potrebbe consumare tutto il credito.
# Non più basso di così: da una stessa connessione (telefoni, studio, biblioteca) possono arrivare più persone.
NEW_PERSONS_PER_IP = 10


@api.post("/persons", status_code=201, dependencies=[Depends(per_ip("person-create", NEW_PERSONS_PER_IP))])
async def create_person(data: PersonCreate):
    alias = data.alias.strip()
    if not alias:
        raise HTTPException(400, "Il nome non può essere vuoto")
    if not data.age_confirmed:
        raise HTTPException(400, "Il servizio è riservato a persone maggiorenni")
    ts = now_iso()
    person = Person(alias=alias, age_confirmed_at=ts, created_at=ts, last_seen_at=ts)
    res = await db.persons.insert_one(person.to_mongo())
    person.id = str(res.inserted_id)
    return {"token": person_token(person.id), "person": person_public(person)}


@api.get("/persons/me")
async def get_me(person: Annotated[Person, Depends(current_person)]):
    doc = await db.sessions.find_one({"person_id": person.id}, sort=[("created_at", -1)])
    data = person_public(person)
    data["current_session"] = {"id": str(doc["_id"]), "status": doc["status"], "mode": doc["mode"]} if doc else None
    # La richiesta allo psicologo: la home ci porta la persona e le dice se può scegliere un altro
    s = Session.from_mongo(doc) if doc else None
    data["step"] = resume_step(s) if s else None
    # Nessun racconto perché l'abbiamo cancellato noi: la home lo dice e propone di iniziarne un altro
    data["story_deleted_at"] = None if s else person.story_deleted_at
    st = request_status(s.match) if s else None
    opt = await change_option(db, s) if st else None
    data["request"] = (
        {
            "status": st,
            "can_change": st in ("declined", "expired", "ended") or bool(opt and opt["reason"] in ("no_reply", "unavailable")),
            "booking": booking_summary(s.booking) if st == "accepted" else None,
        }
        if st else None
    )
    # Chi apre l'app resta collegato: il token si rinnova a ogni apertura
    data["token"] = person_token(person.id, person.token_version)
    return data


@api.post("/persons/me/delete")
async def delete_me(data: DeleteIn, person: Annotated[Person, Depends(current_person)]):
    """Step 12: cancella subito l'account e tutti i dati (racconto, audio, analisi, chat, dati personali)."""
    if not data.confirm:
        raise HTTPException(400, "Conferma la cancellazione")
    await delete_person(db, person.id)
    return {"ok": True}


@api.post("/persons/me/recovery-code")
async def create_recovery_code(response: Response, person: Annotated[Person, Depends(current_person)]):
    """Crea il codice per rientrare da un altro telefono (vedi recovery.py). Si vede solo in questa risposta."""
    code = new_code()
    ts = now_iso()
    res = await db.persons.update_one(
        {"_id": ObjectId(person.id)}, {"$set": {"recovery": {"hash": fingerprint(code), "created_at": ts}}}
    )
    if res.matched_count == 0:
        raise HTTPException(401, "Sessione non valida")
    response.headers["Cache-Control"] = "no-store"
    return {"code": code, "created_at": ts}


@api.post("/persons/recover", dependencies=[Depends(per_ip("person-recover"))])
async def recover(data: RecoverIn, response: Response):
    """Rientra con il codice. Gli altri dispositivi escono e non ricevono più avvisi."""
    h = fingerprint(data.code)
    doc = h and await db.persons.find_one_and_update(
        {"recovery.hash": h},
        {"$inc": {"token_version": 1}, "$set": {"push_tokens": []}},
        return_document=ReturnDocument.AFTER,
    )
    if not doc:
        # Stessa risposta per codice sbagliato, sostituito o di un account cancellato
        raise HTTPException(404, "Codice non valido. Controlla di averlo scritto come l'hai salvato.")
    response.headers["Cache-Control"] = "no-store"
    return {"token": person_token(str(doc["_id"]), doc["token_version"])}


@api.put("/persons/me/push-token")
async def put_push_token(data: PushTokenIn, person: Annotated[Person, Depends(current_person)]):
    """Notifiche sul telefono: l'app manda il codice del telefono dopo che la persona ha detto sì."""
    if not valid_token(data.token):
        raise HTTPException(400, "Codice notifiche non valido")
    await save_token(db, "person", person.id, data.token)
    return {"ok": True}


@api.post("/persons/me/push-token/remove")
async def remove_push_token(data: PushTokenIn, person: Annotated[Person, Depends(current_person)]):
    await remove_token(db, "person", person.id, data.token)
    return {"ok": True}


@api.post("/persons/me/consent")
async def sign_consent(data: ConsentIn, person: Annotated[Person, Depends(current_person)]):
    if data.version != CONSENT_VERSION:
        raise HTTPException(409, "Il testo del consenso è stato aggiornato: rileggilo")
    paths = [p for p in data.signature.paths if p.strip()]
    typed = (data.signature.typed_name or "").strip()
    if not paths and not typed:
        raise HTTPException(400, "Firma mancante")
    if not paths and not same_name(typed, person.alias):
        raise HTTPException(400, f"Per firmare scrivi il nome che hai scelto: {person.alias}")
    if person.consent:
        raise HTTPException(409, "Consenso già firmato")
    consent = Consent(
        version=CONSENT_VERSION,
        text_sha256=hashlib.sha256(CONSENT_TEXT.encode("utf-8")).hexdigest(),
        signature=(
            Signature(paths=paths, width=data.signature.width, height=data.signature.height)
            if paths
            else Signature(typed_name=person.alias)
        ),
        signed_at=now_iso(),
    )
    # Firma, data/ora e versione salvate insieme in un'unica scrittura
    res = await db.persons.update_one(
        {"_id": ObjectId(person.id), "consent": None},
        {"$set": {"consent": seal_consent(consent.model_dump())}},
    )
    if res.modified_count != 1:
        raise HTTPException(409, "Consenso già firmato")
    person.consent = consent
    return person_public(person)


api.include_router(build_story_router(db, current_person))
api.include_router(build_psy_router(db, JWT_SECRET, JWT_ALG))
api.include_router(build_admin_router(db, JWT_SECRET, JWT_ALG))
api.include_router(build_chat_router(db, current_person, psy_auth(db, JWT_SECRET, JWT_ALG)))
api.include_router(build_booking_router(db, current_person, psy_auth(db, JWT_SECRET, JWT_ALG), JWT_SECRET, JWT_ALG))
api.include_router(build_supervision_router(db, psy_auth(db, JWT_SECRET, JWT_ALG)))
api.include_router(build_clinical_consent_router(db, current_person, psy_auth(db, JWT_SECRET, JWT_ALG), JWT_SECRET, JWT_ALG))
app.include_router(api)

# Versione di prova online: l'app web viene servita dallo stesso server (un solo servizio gratuito)
WEB = web_dir()
if WEB:
    WEB_ROOT = WEB.resolve()

    @app.get("/{path:path}", include_in_schema=False)
    async def web_app(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "Not Found")
        f = (WEB_ROOT / path).resolve()
        if path and f.is_file() and WEB_ROOT in f.parents:
            return FileResponse(f)
        return FileResponse(WEB_ROOT / "index.html")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    for name, value in SECURITY_HEADERS.items():
        response.headers.setdefault(name, value)
    if request.url.path.startswith("/api/"):
        # Racconti e chat non restano nella memoria del browser, per esempio su un computer condiviso
        response.headers.setdefault("Cache-Control", "no-store")
    return response


if demo_mode():
    @app.middleware("http")
    async def no_index(request: Request, call_next):
        # Sito di prova: i motori di ricerca non devono mostrarlo
        response = await call_next(request)
        response.headers["X-Robots-Tag"] = "noindex, nofollow"
        return response

# Siti che possono chiamare il server dal browser. Vuoto = tutti (va bene sul computer per sviluppare).
# In prova e in produzione: l'indirizzo dell'app, es. ALLOWED_ORIGINS=https://ascoltamente.it
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=ALLOWED_ORIGINS or ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
