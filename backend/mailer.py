"""Invio delle email (per ora solo "Password dimenticata").

Fornitore scelto da Stefano: Brevo (piano gratuito, 300 email al giorno, server in UE).
- EMAIL_PROVIDER=brevo: usa l'API di Brevo con BREVO_API_KEY e il mittente EMAIL_FROM.
- EMAIL_PROVIDER=fake (prove e test): non invia nulla, salva l'email nella collezione fake_outbox.
"""
import logging
import os
from datetime import datetime, timezone

import httpx

logger = logging.getLogger(__name__)
BREVO_URL = "https://api.brevo.com/v3/smtp/email"


class EmailError(Exception):
    pass


def provider() -> str:
    return os.environ.get("EMAIL_PROVIDER", "fake").lower()


async def send_email(db, to: str, subject: str, text: str) -> None:
    if provider() == "fake":
        await db.fake_outbox.insert_one(
            {"to": to, "subject": subject, "text": text, "created_at": datetime.now(timezone.utc).isoformat()}
        )
        return
    if provider() != "brevo":
        raise EmailError(f"EMAIL_PROVIDER sconosciuto: {provider()}")
    key = os.environ.get("BREVO_API_KEY")
    sender = os.environ.get("EMAIL_FROM")
    if not key or not sender:
        raise EmailError("Mancano BREVO_API_KEY o EMAIL_FROM")
    body = {
        "sender": {"name": "Primo Ascolto", "email": sender},
        "to": [{"email": to}],
        "subject": subject,
        "textContent": text,
    }
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(BREVO_URL, json=body, headers={"api-key": key, "accept": "application/json"})
    if r.status_code >= 300:
        # Mai scrivere nei log l'indirizzo o il testo: solo il codice di errore
        raise EmailError(f"Brevo ha risposto {r.status_code}")
