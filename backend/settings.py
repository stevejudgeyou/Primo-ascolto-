"""Controlli sulle impostazioni all'avvio: con una chiave debole il server non parte, invece di funzionare senza protezione."""
import logging
import os

from demo import PROVIDERS

logger = logging.getLogger(__name__)
MIN_SECRET = 32


def check_settings() -> None:
    # Con questa chiave si firmano gli accessi: chi la indovina entra come chiunque
    if len(os.environ.get("JWT_SECRET", "")) < MIN_SECRET:
        raise RuntimeError(
            f"JWT_SECRET manca o è troppo corta: servono almeno {MIN_SECRET} caratteri casuali. "
            'Generala con: python -c "import secrets; print(secrets.token_urlsafe(48))"'
        )
    if os.environ.get("AUDIO_ENC_KEY") == os.environ.get("DATA_ENC_KEY"):
        raise RuntimeError("AUDIO_ENC_KEY e DATA_ENC_KEY devono essere due chiavi diverse")
    # Con i servizi veri accesi ci sono persone vere: queste due impostazioni vanno bene solo sul computer
    if any(os.environ.get(p, "fake").lower() != "fake" for p in PROVIDERS):
        if not os.environ.get("ALLOWED_ORIGINS", "").strip():
            logger.warning("ALLOWED_ORIGINS è vuoto: qualsiasi sito può chiamare il server dal browser")
        if os.environ.get("RATE_LIMIT_PER_IP", "").strip() == "0":
            logger.warning("RATE_LIMIT_PER_IP è 0: nessun limite ai tentativi di accesso")


def api_docs() -> dict:
    """L'elenco tecnico delle funzioni (/docs) si vede solo con API_DOCS=true, per sviluppare."""
    if os.environ.get("API_DOCS", "").lower() == "true":
        return {}
    return {"docs_url": None, "redoc_url": None, "openapi_url": None}


SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    # Nessun altro sito può mostrare l'app dentro una sua pagina per ingannare chi tocca
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'",
    # Alcuni indirizzi contengono un codice (es. la nuova password): non si passano ad altri siti
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), geolocation=(), microphone=(self)",
    "Strict-Transport-Security": "max-age=31536000",
}
