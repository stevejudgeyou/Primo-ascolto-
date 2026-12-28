"""Limite ai tentativi per indirizzo IP (revisione di sicurezza, dicembre 2026).

Il blocco per account (5 password sbagliate = 15 minuti di attesa, in psy.py e admin.py) non ferma chi
prova una password comune su tante email diverse, né chi crea account a raffica. Qui si conta per
indirizzo IP: oltre RATE_LIMIT_PER_IP tentativi in 15 minuti la risposta è 429 "Troppi tentativi".

Il conteggio sta nella memoria del server: basta per un solo server (come la versione di prova).
Con più server servirà un archivio condiviso.
RATE_LIMIT_PER_IP=0 spegne il limite (solo per i test automatici).
"""
import ipaddress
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
    """L'indirizzo di chi chiama. Dietro un proxy il primo valore di X-Forwarded-For NON va usato: può
    scriverlo chi chiama, e cambiandolo a ogni tentativo aggirerebbe il limite.

    Su Render davanti al server c'è Cloudflare, che scrive l'indirizzo vero in CF-Connecting-IP.
    Senza Cloudflare vale l'ultimo valore di X-Forwarded-For, quello aggiunto dal proxy più vicino a noi.
    """
    if os.environ.get("TRUST_PROXY", "").lower() == "true":
        cf = same_network(request.headers.get("cf-connecting-ip", ""))
        if cf:
            return cf
        # Più intestazioni con lo stesso nome valgono come una sola lista
        last = same_network(",".join(request.headers.getlist("x-forwarded-for")).split(",")[-1])
        if last:
            return last
    host = request.client.host if request.client else "?"
    return same_network(host) or host


def same_network(value: str) -> str | None:
    """Indirizzo controllato, o None. Un IPv6 vale per tutta la sua rete /64: chi ha una connessione di
    casa ne ha miliardi e potrebbe usarne uno nuovo a ogni tentativo."""
    try:
        ip = ipaddress.ip_address(value.strip())
    except ValueError:
        return None
    if ip.version == 6:
        if ip.ipv4_mapped:
            return str(ip.ipv4_mapped)
        return str(ipaddress.ip_network((int(ip), 64), strict=False))
    return str(ip)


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


def per_ip(bucket: str, at_most: int | None = None):
    """Dipendenza FastAPI: es. Depends(per_ip("psy-login")). `at_most`: un limite più stretto di quello generale."""

    async def check(request: Request) -> None:
        n = limit()
        if n <= 0:
            return
        if at_most is not None:
            n = min(n, at_most)
        if not _limiter.hit(f"{bucket}:{client_ip(request)}", n):
            raise HTTPException(429, "Troppi tentativi da questa connessione. Riprova tra 15 minuti.")

    return check
