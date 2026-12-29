"""Notifiche sul telefono (push) con il servizio gratuito di Expo.

Regola di Stefano: nelle notifiche non c'è MAI il testo del racconto o dei messaggi, né il nome
dell'altra persona. Solo avvisi generici, scelti da questo file (i testi sono fissi, non arrivano
dall'utente). Per la persona il testo non nomina nemmeno lo psicologo: la notifica può comparire
sullo schermo bloccato e qualcun altro potrebbe leggerla.

- PUSH_PROVIDER=expo: invia con https://exp.host (gratis). EXPO_ACCESS_TOKEN facoltativo.
- PUSH_PROVIDER=fake (prove e test): non invia nulla, salva l'avviso nella collezione fake_push.

L'invio non blocca mai l'azione che lo provoca: se Expo non risponde, la richiesta o il messaggio
vanno comunque a buon fine e si vedono aprendo l'app.
"""
import asyncio
import logging
import os
import re
from datetime import datetime, timezone
from typing import Iterable, List

import httpx
from bson import ObjectId

logger = logging.getLogger(__name__)
EXPO_URL = "https://exp.host/--/api/v2/push/send"
TOKEN_RE = re.compile(r"^Expo(nent)?PushToken\[[A-Za-z0-9_\-]{10,100}\]$")
MAX_TOKENS = 5  # telefoni per account

# Testi fissi. "url" è la schermata da aprire toccando la notifica (nessun dato della persona).
NOTICES = {
    "psy_new_request": {
        "title": "AscoltaMente",
        "body": "Hai una nuova richiesta. Apri l'app per leggerla.",
        "url": "/psy/requests",
    },
    "psy_new_message": {
        "title": "AscoltaMente",
        "body": "Hai un nuovo messaggio. Apri l'app per leggerlo.",
        "url": "/psy/requests",
    },
    # Il messaggio ha fatto scattare il controllo del pericolo: avviso più forte, mai il contenuto
    "psy_urgent_message": {
        "title": "AscoltaMente",
        "body": "Hai un messaggio segnato come urgente. Aprilo appena puoi.",
        "url": "/psy/requests",
    },
    "psy_booking_update": {
        "title": "AscoltaMente",
        "body": "Hai un aggiornamento su un incontro. Apri l'app per vederlo.",
        "url": "/psy/requests",
    },
    # Il giorno prima di un incontro fissato (reminders.remind_meetings). Mai l'ora, il luogo o con chi
    "psy_meeting_soon": {
        "title": "AscoltaMente",
        "body": "Hai un appuntamento nelle prossime 24 ore. Apri l'app per i dettagli.",
        "url": "/psy/requests",
    },
    "person_meeting_soon": {
        "title": "AscoltaMente",
        "body": "Hai un appuntamento nelle prossime 24 ore. Apri l'app per i dettagli.",
        "url": "/story/booking",
    },
    # La persona ha scelto un altro psicologo: la richiesta sparisce dall'elenco. Senza dire perché
    "psy_request_closed": {
        "title": "AscoltaMente",
        "body": "Una richiesta è stata chiusa e non è più in elenco. Apri l'app per vedere quelle rimaste.",
        "url": "/psy/requests",
    },
    # La persona ha cancellato il suo account o cambiato psicologo: l'incontro non compare più nell'app
    "psy_booking_gone": {
        "title": "AscoltaMente",
        "body": "Un incontro è stato annullato e non è più in elenco. Apri l'app per vedere quelli rimasti.",
        "url": "/psy/requests",
    },
    # Un consenso firmato da scaricare prima che si cancelli (handover.py)
    "psy_document": {
        "title": "AscoltaMente",
        "body": "Hai un documento da scaricare e conservare. Apri l'app entro 30 giorni.",
        "url": "/psy/requests",
    },
    # Supervisione tra colleghi: chi riceve una richiesta ha 48 ore per rispondere
    "psy_supervision_request": {
        "title": "AscoltaMente",
        "body": "Un collega ti ha chiesto una supervisione. Hai 48 ore per rispondere.",
        "url": "/psy/supervision",
    },
    "psy_supervision_update": {
        "title": "AscoltaMente",
        "body": "Hai un aggiornamento sulla supervisione. Apri l'app per vederlo.",
        "url": "/psy/supervision",
    },
    "psy_supervision_message": {
        "title": "AscoltaMente",
        "body": "Hai un nuovo messaggio nella supervisione. Apri l'app per leggerlo.",
        "url": "/psy/supervision",
    },
    "person_update": {
        "title": "AscoltaMente",
        "body": "Hai un aggiornamento. Apri l'app per vederlo.",
        "url": "/story/match",
    },
    # 30 giorni prima di cancellare un account non usato da 12 mesi: aprire l'app basta per tenerlo
    "person_unused": {
        "title": "AscoltaMente",
        "body": "Non apri l'app da molto tempo. Aprila se vuoi tenere il tuo account.",
        "url": "/",
    },
    "person_new_message": {
        "title": "AscoltaMente",
        "body": "Hai un nuovo messaggio. Apri l'app per leggerlo.",
        "url": "/story/match",
    },
}

COLLECTION = {"person": "persons", "psy": "psychologists"}


def provider() -> str:
    return os.environ.get("PUSH_PROVIDER", "fake").lower()


def valid_token(token: str) -> bool:
    return bool(TOKEN_RE.match(token or ""))


def _oid(user_id: str):
    return ObjectId(user_id) if ObjectId.is_valid(user_id) else user_id


async def save_token(db, kind: str, user_id: str, token: str) -> None:
    """Collega il telefono a questo account. Lo stesso telefono non resta collegato ad altri account:
    se qualcuno cambia account sullo stesso telefono, il vecchio account non gli manda più avvisi."""
    for coll in COLLECTION.values():
        await db[coll].update_many({"push_tokens": token}, {"$pull": {"push_tokens": token}})
    await db[COLLECTION[kind]].update_one(
        {"_id": _oid(user_id)}, {"$push": {"push_tokens": {"$each": [token], "$slice": -MAX_TOKENS}}}
    )


async def remove_token(db, kind: str, user_id: str, token: str) -> None:
    await db[COLLECTION[kind]].update_one({"_id": _oid(user_id)}, {"$pull": {"push_tokens": token}})


async def _drop_dead(db, tokens: Iterable[str]) -> None:
    tokens = list(tokens)
    for coll in COLLECTION.values():
        await db[coll].update_many({"push_tokens": {"$in": tokens}}, {"$pull": {"push_tokens": {"$in": tokens}}})


async def _send(db, tokens: List[str], notice: str) -> None:
    n = NOTICES[notice]
    if provider() == "fake":
        await db.fake_push.insert_one(
            {"tokens": tokens, "notice": notice, "title": n["title"], "body": n["body"], "url": n["url"],
             "created_at": datetime.now(timezone.utc).isoformat()}
        )
        return
    if provider() != "expo":
        logger.error("PUSH_PROVIDER sconosciuto: %s", provider())
        return
    messages = [
        {"to": t, "title": n["title"], "body": n["body"], "data": {"url": n["url"]}, "sound": "default",
         "priority": "high", "channelId": "default"}
        for t in tokens
    ]
    headers = {"accept": "application/json", "content-type": "application/json"}
    if os.environ.get("EXPO_ACCESS_TOKEN"):
        headers["authorization"] = f"Bearer {os.environ['EXPO_ACCESS_TOKEN']}"
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(EXPO_URL, json=messages, headers=headers)
    if r.status_code >= 300:
        # Mai scrivere nei log i codici dei telefoni: solo l'esito
        logger.warning("Expo push ha risposto %s", r.status_code)
        return
    tickets = r.json().get("data") or []
    dead = [
        t for t, tk in zip(tokens, tickets)
        if tk.get("status") == "error" and (tk.get("details") or {}).get("error") == "DeviceNotRegistered"
    ]
    if dead:
        await _drop_dead(db, dead)


async def notify(db, kind: str, user_id: str, notice: str) -> None:
    """Manda l'avviso a tutti i telefoni dell'account. Non solleva mai errori."""
    try:
        doc = await db[COLLECTION[kind]].find_one({"_id": _oid(user_id)}, {"push_tokens": 1})
        tokens = (doc or {}).get("push_tokens") or []
        if tokens:
            await _send(db, tokens, notice)
    except Exception as exc:  # noqa: BLE001 - un avviso perso non deve rompere nulla
        logger.warning("Invio notifica non riuscito: %s", type(exc).__name__)


_tasks: set = set()


def notify_later(db, kind: str, user_id: str, notice: str) -> None:
    """Come notify, ma in sottofondo: la risposta all'utente non aspetta Expo."""
    task = asyncio.create_task(notify(db, kind, user_id, notice))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
