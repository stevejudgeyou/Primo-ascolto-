"""Avviso alla persona quando può scegliere un altro psicologo.

Tre casi (gli stessi che la persona vede in "Il tuo psicologo"):
- la richiesta è scaduta: 48 ore senza risposta;
- lo psicologo ha accettato ma non risponde da 48 ore (story.change_option);
- lo psicologo non è più disponibile.

L'avviso è quello generico di push.py ("Hai un aggiornamento"), arriva una volta sola per ogni caso e
solo di giorno: una notifica alle 3 di notte può agitare chi sta già male.
Chi non ha gli avvisi attivi trova lo stesso messaggio quando riapre l'app (server.get_me).
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from push import notify
from retention import UNUSED_DAYS, UNUSED_NOTICE_DAYS
from story import REQUEST_HOURS, Session, change_option, request_status

logger = logging.getLogger(__name__)

ROME = ZoneInfo("Europe/Rome")
DAY_START, DAY_END = 9, 21  # ora italiana
EVERY_S = 10 * 60


def daytime(at: datetime) -> bool:
    return DAY_START <= at.astimezone(ROME).hour < DAY_END


async def reason_to_notify(db, s: Session) -> Optional[str]:
    """Un codice diverso per ogni caso: lo stesso caso non viene avvisato due volte."""
    if request_status(s.match) == "expired":
        return f"expired:{s.match.chosen_at}"
    opt = await change_option(db, s)
    if not opt or not opt["allowed"] or opt["reason"] == "cancelled":
        return None  # la disdetta l'ha fatta la persona, oppure ha già avuto il suo avviso (booking.py)
    return f"{opt['reason']}:{opt['from'] or s.match.chosen_at}"


async def remind(db, at: Optional[datetime] = None) -> int:
    at = at or datetime.now(timezone.utc)
    if not daytime(at):
        return 0
    sent = 0
    # Le richieste più giovani di 48 ore contano solo se lo psicologo non è più disponibile
    verified = {str(d["_id"]) async for d in db.psychologists.find({"albo_verified": True}, {"_id": 1})}
    old = (datetime.now(timezone.utc) - timedelta(hours=REQUEST_HOURS)).isoformat()
    query = {
        "match.status": {"$in": ["pending", "accepted"]},
        "$or": [{"match.chosen_at": {"$lte": old}}, {"match.chosen_id": {"$nin": list(verified)}}],
    }
    async for doc in db.sessions.find(query):
        try:
            s = Session.from_mongo(doc)
            why = await reason_to_notify(db, s)
            if not why or doc.get("reminded_for") == why:
                continue
            # Prima si segna, poi si avvisa: con due server l'avviso parte comunque una volta sola
            res = await db.sessions.update_one(
                {"_id": doc["_id"], "match.chosen_at": s.match.chosen_at, "match.status": s.match.status,
                 "reminded_for": {"$ne": why}},
                {"$set": {"reminded_for": why}},
            )
            if res.modified_count:
                await notify(db, "person", s.person_id, "person_update")
                sent += 1
        except Exception:  # noqa: BLE001 - un racconto con un problema non ferma gli altri
            logger.exception("Avviso alla persona non riuscito")
    return sent


async def remind_unused(db, at: Optional[datetime] = None) -> int:
    """Avvisa una volta, 30 giorni prima, chi sta per perdere l'account perché non lo usa (vedi retention.sweep)."""
    at = at or datetime.now(timezone.utc)
    if not daytime(at):
        return 0
    sent = 0
    limit = (at - timedelta(days=UNUSED_DAYS - UNUSED_NOTICE_DAYS)).isoformat()
    query = {"last_seen_at": {"$lt": limit}, "unused_notice_at": None, "push_tokens.0": {"$exists": True}}
    async for p in db.persons.find(query, {"_id": 1}):
        if await db.sessions.find_one({"person_id": str(p["_id"])}, {"_id": 1}):
            continue
        res = await db.persons.update_one({"_id": p["_id"], **query}, {"$set": {"unused_notice_at": at.isoformat()}})
        if res.modified_count:
            await notify(db, "person", str(p["_id"]), "person_unused")
            sent += 1
    return sent


async def reminder_loop(db) -> None:
    """Gira per sempre. Un errore non ferma i giri successivi."""
    while True:
        try:
            await remind(db)
            await remind_unused(db)
        except Exception:  # noqa: BLE001
            logger.exception("Controllo degli avvisi fallito")
        await asyncio.sleep(EVERY_S)
