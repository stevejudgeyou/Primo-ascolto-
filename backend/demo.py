"""Versione di prova online (DEMO_MODE=true): solo dati inventati, nessun servizio esterno.

Cosa cambia con DEMO_MODE=true:
- il server si rifiuta di partire se trascrizione, analisi IA, email o notifiche non sono "fake":
  nella prova non deve partire niente verso persone o servizi veri;
- le chiavi di cifratura possono essere stringhe casuali qualsiasi (Render le genera da solo):
  da ognuna si ricava una chiave valida. In produzione restano obbligatorie le chiavi Fernet vere;
- se ci sono DEMO_ADMIN_EMAIL e DEMO_ADMIN_PASSWORD, all'avvio si crea l'accesso al pannello admin
  (sul piano gratuito di Render non c'è un terminale per lanciare admin_psy.py);
- DEMO_ADMIN_RESET_2FA fa ripartire da zero il secondo codice del pannello, se si perdono telefono e codici di
  riserva. Si scrive un testo qualsiasi (es. la data): ogni testo nuovo vale una volta sola, ai riavvii non succede nulla;
- ogni risposta chiede ai motori di ricerca di non indicizzare il sito;
- l'app web, se presente nella cartella WEB_DIR, viene servita dallo stesso server.
"""
import base64
import hashlib
import os
from datetime import datetime, timezone
from pathlib import Path

from cryptography.fernet import Fernet

PROVIDERS = ("TRANSCRIBE_PROVIDER", "ANALYSIS_PROVIDER", "EMAIL_PROVIDER", "PUSH_PROVIDER")
KEYS = ("AUDIO_ENC_KEY", "DATA_ENC_KEY")


def demo_mode() -> bool:
    return os.environ.get("DEMO_MODE", "false").lower() == "true"


def _valid_fernet(key: str) -> bool:
    try:
        Fernet(key.encode())
        return True
    except Exception:  # noqa: BLE001
        return False


def prepare_env() -> None:
    """Da chiamare all'avvio, prima di costruire le parti del server."""
    if not demo_mode():
        return
    real = [p for p in PROVIDERS if os.environ.get(p, "fake").lower() != "fake"]
    if real:
        raise RuntimeError(f"DEMO_MODE: questi servizi devono essere 'fake' nella versione di prova: {', '.join(real)}")
    for name in KEYS:
        value = os.environ.get(name, "")
        if not value:
            raise RuntimeError(f"DEMO_MODE: manca {name}")
        if not _valid_fernet(value):
            os.environ[name] = base64.urlsafe_b64encode(hashlib.sha256(value.encode()).digest()).decode()


async def seed_admin(db) -> None:
    if not demo_mode():
        return
    email = (os.environ.get("DEMO_ADMIN_EMAIL") or "").strip().lower()
    password = os.environ.get("DEMO_ADMIN_PASSWORD") or ""
    if not email or len(password) < 12:
        return
    # import qui: questi moduli leggono le chiavi già preparate
    from admin_2fa import RESET
    from psy import check_password, hash_password

    doc = await db.admins.find_one({"email": email})
    # Solo se la password è cambiata: un riavvio non deve togliere il blocco dopo troppi tentativi né chiudere gli accessi
    if not doc or not check_password(password, doc["password_hash"]):
        await db.admins.update_one(
            {"email": email},
            {"$set": {"password_hash": hash_password(password), "failed_logins": 0, "locked_until": None},
             "$inc": {"sv": 1},
             "$setOnInsert": {"created_at": datetime.now(timezone.utc).isoformat()}},
            upsert=True,
        )
    reset = (os.environ.get("DEMO_ADMIN_RESET_2FA") or "").strip()
    if reset:
        await db.admins.update_one(
            {"email": email, "reset_2fa": {"$ne": reset}}, {**RESET, "$set": {**RESET["$set"], "reset_2fa": reset}}
        )


def web_dir() -> Path | None:
    d = os.environ.get("WEB_DIR")
    p = Path(d) if d else None
    return p if p and (p / "index.html").is_file() else None
