"""Secondo codice per entrare nel pannello di amministrazione.

Dal pannello si decide quali psicologi vengono proposti alle persone: la sola password non basta.
Dopo la password serve il codice di 6 cifre di un'app gratuita sul telefono (Google Authenticator o
simili). È lo standard TOTP (RFC 6238): funziona senza rete, senza SMS e senza servizi a pagamento.

- È obbligatorio: finché non è attivo, la password permette solo di attivarlo.
- La chiave condivisa con il telefono sta nel database cifrata con DATA_ENC_KEY.
- Ogni codice vale una volta sola. Dopo 5 codici sbagliati l'accesso si blocca; se i blocchi si ripetono
  l'attesa raddoppia (chi arriva qui conosce già la password).
- Telefono perso: 8 codici di riserva, ognuno vale una volta. Nel database c'è solo la loro impronta.
- Persi anche quelli: `admin_psy.py azzera-codice EMAIL`, o DEMO_ADMIN_RESET_2FA nella versione di prova.
  Lo può fare solo chi controlla già il server.
- "sv" è la versione degli accessi: quando cambia, tutti gli accessi aperti e i passaggi a metà decadono.
"""
import base64
import hashlib
import hmac
import os
import secrets
import struct
import time
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote

import segno
from fastapi import HTTPException

from datacrypt import seal, unseal
from psy import LOCK_MINUTES
from recovery import ALPHABET

STEP_S = 30
DIGITS = 6
WINDOW = 1  # vale anche il codice appena prima e appena dopo: l'orologio del telefono può non essere preciso
MAX_WRONG_CODES = 5
MAX_LOCK_MINUTES = 24 * 60
RECOVERY_CODES = 8
RECOVERY_LENGTH = 10
ISSUER = "AscoltaMente"

# Tutto quello che va tolto per ripartire da zero (telefono e codici di riserva persi)
RESET = {
    "$unset": {"totp": "", "totp_pending": "", "recovery_codes": ""},
    "$set": {"failed_codes": 0, "code_locks": 0, "failed_logins": 0, "locked_until": None},
    "$inc": {"sv": 1},
}


def now() -> datetime:
    return datetime.now(timezone.utc)


# ---------- il codice di 6 cifre ----------
def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode()


def totp(secret: str, step: int) -> str:
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10**DIGITS).zfill(DIGITS)


def current_step(at: Optional[float] = None) -> int:
    return int((time.time() if at is None else at) // STEP_S)


def matching_step(secret: str, code: str, after: int = -1, at: Optional[float] = None) -> Optional[int]:
    """L'intervallo a cui corrisponde il codice, o None. `after`: l'ultimo intervallo già usato."""
    raw = "".join(c for c in code if not c.isspace())
    if len(raw) != DIGITS or not (raw.isascii() and raw.isdigit()):
        return None
    here = current_step(at)
    for step in range(here - WINDOW, here + WINDOW + 1):
        if step > after and hmac.compare_digest(totp(secret, step), raw):
            return step
    return None


def setup_view(secret: str, email: str) -> dict:
    uri = f"otpauth://totp/{quote(ISSUER)}:{quote(email)}?secret={secret}&issuer={quote(ISSUER)}"
    qr = ["".join("1" if dark else "0" for dark in row) for row in segno.make(uri, error="m", micro=False).matrix]
    return {"secret": secret, "uri": uri, "qr": qr}


# ---------- i codici di riserva ----------
def recovery_fingerprint(code: str) -> Optional[str]:
    raw = "".join(c for c in code.upper() if c.isalnum())
    if len(raw) != RECOVERY_LENGTH or any(c not in ALPHABET for c in raw):
        return None
    return hmac.new(os.environ["DATA_ENC_KEY"].encode(), f"admin-recovery:{raw}".encode(), hashlib.sha256).hexdigest()


def new_recovery_codes() -> tuple[list[str], list[str]]:
    """I codici da mostrare una volta sola e le impronte da salvare."""
    raws = ["".join(secrets.choice(ALPHABET) for _ in range(RECOVERY_LENGTH)) for _ in range(RECOVERY_CODES)]
    codes = [f"{r[:5]}-{r[5:]}" for r in raws]
    return codes, [recovery_fingerprint(c) for c in codes]


# ---------- blocco ----------
def refuse_if_locked(doc: dict) -> None:
    until = doc.get("locked_until")
    left = datetime.fromisoformat(until) - now() if until else timedelta(0)
    if left > timedelta(0):
        minutes = int(left.total_seconds() // 60) + 1
        wait = f"{minutes} minuti" if minutes > 1 else "un minuto"
        if minutes > 90:
            wait = f"circa {round(minutes / 60)} ore"
        raise HTTPException(429, f"Troppi tentativi. Riprova tra {wait}.")


# ---------- operazioni sull'account ----------
def sv_filter(doc_id, sv: int) -> dict:
    # Gli account creati prima di questa modifica non hanno il campo "sv"
    return {"_id": doc_id, "sv": {"$in": [0, None]} if sv == 0 else sv}


async def pending_secret(db, doc: dict, setup_id: str) -> str:
    """La chiave da mettere nell'app dei codici: non vale niente finché non si conferma con un codice.

    `setup_id` è l'attivazione in corso: se il browser ricarica la pagina la chiave resta la stessa, ma chi entra
    da un'altra parte ne riceve una diversa (e annulla la prima). Nessuno può vedere la chiave di un altro.
    """
    pending = doc.get("totp_pending")
    if pending and pending["setup_id"] == setup_id:
        return unseal(pending["secret"])
    secret = new_secret()
    await db.admins.update_one(
        sv_filter(doc["_id"], doc.get("sv") or 0),
        {"$set": {"totp_pending": {"secret": seal(secret), "setup_id": setup_id}}},
    )
    return secret


async def enable(db, doc: dict, setup_id: str, code: str) -> tuple[dict, list[str]]:
    """Attiva il telefono nuovo (e scollega quello vecchio). Restituisce l'account aggiornato e i codici di riserva."""
    pending = doc.get("totp_pending")
    if not pending or pending["setup_id"] != setup_id:
        raise HTTPException(409, "Ricomincia: entra di nuovo con email e password.")
    step = matching_step(unseal(pending["secret"]), code)
    if step is None:
        raise HTTPException(400, "Il codice non corrisponde. Controlla di usare la voce AscoltaMente e riprova con il codice nuovo.")
    codes, prints = new_recovery_codes()
    res = await db.admins.find_one_and_update(
        {**sv_filter(doc["_id"], doc.get("sv") or 0), "totp_pending.secret": pending["secret"]},
        {
            "$set": {
                "totp": {"secret": pending["secret"], "last_step": step, "enabled_at": now().isoformat()},
                "recovery_codes": prints,
                "failed_codes": 0,
                "code_locks": 0,
            },
            "$unset": {"totp_pending": ""},
            "$inc": {"sv": 1},
        },
        return_document=True,
    )
    if not res:
        raise HTTPException(409, "Ricomincia: entra di nuovo con email e password.")
    return res, codes


async def check_second(db, doc: dict, code: str) -> dict:
    """Controlla il codice del telefono o uno di riserva, e lo consuma. Restituisce l'account aggiornato."""
    refuse_if_locked(doc)
    # Il tentativo si conta PRIMA di controllare: tante richieste insieme non aggirano il limite
    doc = await db.admins.find_one_and_update(
        {**sv_filter(doc["_id"], doc.get("sv") or 0), "locked_until": doc.get("locked_until"), "totp": {"$exists": True}},
        {"$inc": {"failed_codes": 1}},
        return_document=True,
    )
    if not doc or doc["failed_codes"] > MAX_WRONG_CODES:
        raise HTTPException(429, "Troppi tentativi. Riprova tra poco.")

    done = {"$set": {"failed_codes": 0, "code_locks": 0, "locked_until": None}}
    step = matching_step(unseal(doc["totp"]["secret"]), code, after=doc["totp"]["last_step"])
    print_ = recovery_fingerprint(code)
    res = None
    # Il filtro ricontrolla che il codice non sia stato usato nel frattempo da un'altra richiesta
    if step is not None:
        res = await db.admins.find_one_and_update(
            {"_id": doc["_id"], "sv": doc["sv"], "totp.last_step": {"$lt": step}},
            {"$set": {**done["$set"], "totp.last_step": step}},
            return_document=True,
        )
    elif print_ is not None:
        res = await db.admins.find_one_and_update(
            {"_id": doc["_id"], "sv": doc["sv"], "recovery_codes": print_},
            {**done, "$pull": {"recovery_codes": print_}},
            return_document=True,
        )
    if res:
        return res

    if doc["failed_codes"] >= MAX_WRONG_CODES:
        minutes = min(MAX_LOCK_MINUTES, LOCK_MINUTES * 2 ** min(doc.get("code_locks", 0), 10))
        await db.admins.update_one(
            {"_id": doc["_id"]},
            {"$set": {"failed_codes": 0, "locked_until": (now() + timedelta(minutes=minutes)).isoformat()}, "$inc": {"code_locks": 1}},
        )
    raise HTTPException(400, "Codice non valido. Ogni codice vale una volta sola: aspetta che ne compaia uno nuovo e riprova.")


async def replace_recovery_codes(db, doc: dict) -> list[str]:
    codes, prints = new_recovery_codes()
    await db.admins.update_one({"_id": doc["_id"], "sv": doc["sv"]}, {"$set": {"recovery_codes": prints}})
    return codes
