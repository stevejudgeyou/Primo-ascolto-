"""Limite ai tentativi per indirizzo IP (revisione di sicurezza, dicembre 2026).

Il blocco per account (5 password sbagliate = 15 minuti di attesa, in psy.py e admin.py) non ferma chi
prova una password comune su tante email diverse, né chi crea account a raffica. Qui si conta per
indirizzo IP: oltre RATE_LIMIT_PER_IP tentativi in 15 minuti la risposta è 429 "Troppi tentativi".

Il conteggio sta nella memoria del server: basta per un solo server (come la versione di prova).
Con più server servirà un archivio condiviso.
RATE_LIMIT_PER_IP=0 spegne il limite (solo per i test automatici).
"""
import os
import time
from collections import defaultdict, deque
from typing import Deque, Dict

from fastapi import HTTPException, Request

WINDOW_S = 15 * 60
DEFAULT_LIMIT = 30


def limit() -> int:
    try:
        return int(os.environ.get("RATE_LIMIT_PER_IP", DEFAULT_LIMIT))
    except ValueError:
        return DEFAULT_LIMIT


def client_ip(request: Request) -> str:
    # Su Render (e dietro qualsiasi proxy) l'indirizzo vero è il primo di X-Forwarded-For
    if os.environ.get("TRUST_PROXY", "").lower() == "true":
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd:
            return fwd.split(",")[0].strip()
    return request.client.host if request.client else "?"


class Limiter:
    def __init__(self) -> None:
        self.hits: Dict[str, Deque[float]] = defaultdict(deque)

    def hit(self, key: str, max_hits: int, now: float | None = None) -> bool:
        """Registra un tentativo. False = troppi tentativi nella finestra."""
        now = time.monotonic() if now is None else now
        q = self.hits[key]
        while q and q[0] <= now - WINDOW_S:
            q.popleft()
        if len(q) >= max_hits:
            return False
        q.append(now)
        if len(self.hits) > 50_000:  # non far crescere la memoria all'infinito
            for k in [k for k, v in self.hits.items() if not v or v[-1] <= now - WINDOW_S]:
                del self.hits[k]
        return True


_limiter = Limiter()


def per_ip(bucket: str):
    """Dipendenza FastAPI: es. Depends(per_ip("psy-login"))."""

    async def check(request: Request) -> None:
        n = limit()
        if n <= 0:
            return
        if not _limiter.hit(f"{bucket}:{client_ip(request)}", n):
            raise HTTPException(429, "Troppi tentativi da questa connessione. Riprova tra 15 minuti.")

    return check
