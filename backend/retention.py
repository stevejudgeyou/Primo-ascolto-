"""Step 12: conservazione e cancellazione dei dati.

Regole (decise con Stefano, dicembre 2026):
- Audio: si cancella appena la persona conferma il testo in "Rileggi" (vedi story.confirm_review).
  Il controllo notturno cancella anche quelli rimasti per errore.
- Racconto non accettato: se nessuno psicologo accetta entro 30 giorni, si cancellano racconto,
  trascrizione, analisi, scelte, richieste e chat. Dopo un rifiuto o una scadenza restano almeno
  7 giorni per scegliere ancora (vedi story.story_delete_at). La persona vede la data nell'app.
  L'account resta (deciso da Stefano, 24/12/2026): la home lo dice e si può raccontare di nuovo.
- Account non usato: dopo 12 mesi senza aprire l'app si cancella anche l'account (deciso da Stefano,
  24/12/2026). 30 giorni prima parte un avviso generico a chi ha le notifiche (vedi reminders.py).
  Chi ha un racconto accettato NON rientra nella regola: insieme all'account sparirebbero la chat e il
  consenso firmato che servono anche allo psicologo (termine da decidere con il consulente).
- Persona che non ha mai iniziato un racconto: account cancellato dopo 30 giorni.
- Consenso firmato: se la persona cambia psicologo o cancella l'account, resta 30 giorni allo psicologo che deve
  scaricarlo e conservarlo (vedi handover.py).
- La persona e lo psicologo possono cancellare il loro account quando vogliono.

Controllo automatico: ogni notte alle 3 (ora italiana), e una volta all'avvio del server. Un racconto o un punto che
dà errore si segna nei log e si salta: i dati delle altre persone si cancellano lo stesso.
Si può lanciare anche a mano: `python retention.py`.
"""
import asyncio
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from bson import ObjectId

import handover
from datacrypt import bare_session_doc, seal_legacy_persons, seal_legacy_sessions

from push import notify
from supervision import delete_for_psychologist
from story import STORY_DAYS, Session, delete_audio_file, drop_audio, has_meeting, request_status, story_delete_at

logger = logging.getLogger(__name__)

ROME = ZoneInfo("Europe/Rome")
NIGHT_HOUR = 3
UNUSED_DAYS = 365  # come la durata dell'accesso (server.PERSON_TOKEN_DAYS)
UNUSED_NOTICE_DAYS = 30  # quanto prima parte l'avviso


def now() -> datetime:
    return datetime.now(timezone.utc)


def read_session(doc: dict) -> Session:
    """Un racconto che non si riesce a leggere va comunque cancellato quando è ora: per questo bastano date e stato."""
    try:
        return Session.from_mongo(doc)
    except Exception:  # noqa: BLE001
        logger.exception("Racconto %s non leggibile: uso solo date e stato", doc["_id"])
        return Session.from_mongo(bare_session_doc(doc))


async def delete_session(db, doc: dict) -> None:
    """Cancella un racconto con tutto quello che gli è collegato: file audio e messaggi della chat."""
    sid = str(doc["_id"])
    file_id = (doc.get("audio") or {}).get("file_id")
    if file_id:
        await delete_audio_file(db, file_id)
    await db.messages.delete_many({"session_id": sid})
    await db.sessions.delete_one({"_id": doc["_id"]})


async def delete_person(db, person_id: str) -> None:
    """Cancella l'account della persona: racconti, audio, chat, incontro, dati personali, consenso.

    Il consenso firmato con lo psicologo resta a lui, da scaricare entro qualche settimana."""
    waiting = []
    async for doc in db.sessions.find({"person_id": person_id}):
        s = read_session(doc)
        if has_meeting(s):
            waiting.append(s.match.chosen_id)
        await handover.keep_signed_consent(db, doc)
        await delete_session(db, doc)
    await db.persons.delete_one({"_id": ObjectId(person_id)})
    for psy_id in waiting:  # lo psicologo non deve aspettare qualcuno che non verrà
        await notify(db, "psy", psy_id, "psy_booking_gone")


async def delete_psychologist(db, psy_id: str) -> int:
    """Cancella l'account dello psicologo.

    Le richieste in attesa o accettate si chiudono ("ended"): la persona può scegliere un altro
    professionista. I messaggi della chat e il consenso informato con questo psicologo si cancellano.
    """
    ts = now().isoformat()
    closed = 0
    async for doc in db.sessions.find({"match.chosen_id": psy_id}):
        s = read_session(doc)
        if request_status(s.match) in ("pending", "accepted"):
            await db.sessions.update_one(
                {"_id": doc["_id"], "match.chosen_id": psy_id},
                {
                    "$set": {"match.status": "ended", "match.ended_at": ts},
                    "$addToSet": {"tried_ids": psy_id},
                    "$unset": {"clinical_consent": "", "booking": ""},
                },
            )
            if has_meeting(s):
                await notify(db, "person", s.person_id, "person_update")
            closed += 1
    await db.messages.delete_many({"psy_id": psy_id})
    await delete_for_psychologist(db, psy_id)
    await handover.delete_for_psychologist(db, psy_id)
    await db.psychologists.delete_one({"_id": ObjectId(psy_id)})
    return closed


async def _each(cursor, action) -> int:
    """Esegue `action` su ogni documento e conta quante volte ha fatto qualcosa. Un errore non ferma gli altri."""
    n = 0
    async for doc in cursor:
        try:
            n += int(await action(doc) or 0)
        except Exception:  # noqa: BLE001
            logger.exception("Controllo conservazione dati: %s saltato", doc["_id"])
    return n


async def _drop_old_audio(db, at: datetime) -> int:
    """Audio rimasti dopo la conferma del testo (rete di sicurezza)."""
    async def drop(doc):
        await drop_audio(db, read_session(doc))
        return 1

    return await _each(db.sessions.find({"audio.file_id": {"$ne": None}, "review.confirmed_at": {"$ne": None}}), drop)


async def _drop_stories(db, at: datetime) -> int:
    """Racconti che nessuno psicologo ha accettato: si cancella il racconto con tutto ciò che contiene, non l'account."""
    async def drop(doc):
        s = read_session(doc)
        when = story_delete_at(s)
        if not when or datetime.fromisoformat(when) > at:
            return 0
        # Prima il segno sull'account, poi la cancellazione: senza, _drop_never_started lo prenderebbe per uno mai usato
        await db.persons.update_one({"_id": ObjectId(s.person_id)}, {"$set": {"story_deleted_at": at.isoformat()}})
        await delete_session(db, doc)
        return 1

    old = (at - timedelta(days=STORY_DAYS)).isoformat()
    return await _each(db.sessions.find({"created_at": {"$lt": old}, "match.status": {"$ne": "accepted"}}), drop)


async def _drop_never_started(db, at: datetime) -> int:
    """Account che non hanno mai avuto un racconto, dopo 30 giorni."""
    async def drop(p):
        if await db.sessions.find_one({"person_id": str(p["_id"])}, {"_id": 1}):
            return 0
        return (await db.persons.delete_one({"_id": p["_id"]})).deleted_count

    old = (at - timedelta(days=STORY_DAYS)).isoformat()
    return await _each(db.persons.find({"created_at": {"$lt": old}, "story_deleted_at": None}, {"_id": 1}), drop)


async def _drop_unused(db, at: datetime) -> int:
    """Account rimasti senza racconto e non usati da 12 mesi."""
    # Per quelli creati prima di questa regola non sappiamo l'ultimo utilizzo: i 12 mesi partono da oggi
    await db.persons.update_many({"last_seen_at": None}, {"$set": {"last_seen_at": at.isoformat()}})
    limit = (at - timedelta(days=UNUSED_DAYS)).isoformat()

    async def drop(p):
        if await db.sessions.find_one({"person_id": str(p["_id"])}, {"_id": 1}):
            return 0
        # La data si ricontrolla qui: se la persona rientra proprio adesso, l'account resta
        return (await db.persons.delete_one({"_id": p["_id"], "last_seen_at": {"$lt": limit}})).deleted_count

    return await _each(db.persons.find({"last_seen_at": {"$lt": limit}}, {"_id": 1}), drop)


async def sweep(db, at: Optional[datetime] = None) -> dict:
    """Il controllo notturno. Restituisce quante cose ha cancellato (solo numeri, niente contenuti)."""
    at = at or now()
    steps = {
        "sealed": lambda: seal_legacy_sessions(db),  # racconti salvati in chiaro prima della cifratura: si cifrano
        "sealed_names": lambda: seal_legacy_persons(db),
        "audio": lambda: _drop_old_audio(db, at),
        "stories": lambda: _drop_stories(db, at),
        "persons": lambda: _drop_never_started(db, at),
        "unused": lambda: _drop_unused(db, at),
        "consents": lambda: handover.drop_expired(db, at),  # consensi lasciati allo psicologo: tempo per scaricarli finito
    }
    out = dict.fromkeys(steps, 0)
    for name, step in steps.items():
        try:
            out[name] = await step()
        except Exception:  # noqa: BLE001 - un punto che non riesce non ferma gli altri
            logger.exception("Controllo conservazione dati: punto \"%s\" non riuscito", name)
    logger.info("Controllo conservazione dati: %s", out)
    return out


def seconds_until_night(at: Optional[datetime] = None) -> float:
    local = (at or now()).astimezone(ROME)
    nxt = local.replace(hour=NIGHT_HOUR, minute=0, second=0, microsecond=0)
    if nxt <= local:
        nxt = (local + timedelta(days=1)).replace(hour=NIGHT_HOUR, minute=0, second=0, microsecond=0)
    return (nxt - local).total_seconds()


def job_enabled() -> bool:
    return os.environ.get("RETENTION_JOB", "true").lower() in ("1", "true", "yes")


async def nightly(db) -> None:
    """Gira per sempre: un controllo all'avvio, poi uno ogni notte. Un errore non ferma i giri successivi."""
    while True:
        try:
            await sweep(db)
        except Exception:  # noqa: BLE001
            logger.exception("Controllo conservazione dati fallito")
        await asyncio.sleep(seconds_until_night())


if __name__ == "__main__":
    from pathlib import Path

    from dotenv import load_dotenv
    from pymongo import AsyncMongoClient

    load_dotenv(Path(__file__).parent / ".env")
    logging.basicConfig(level=logging.INFO)

    async def main() -> None:
        client = AsyncMongoClient(os.environ["MONGO_URL"], tz_aware=True)
        try:
            print(await sweep(client[os.environ["DB_NAME"]]))
        finally:
            await client.close()

    asyncio.run(main())
