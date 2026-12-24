"""Codice per rientrare da un altro telefono.

La persona non ha email né password: l'accesso sta solo sul suo telefono. Se vuole, crea un codice da
conservare: è facoltativo, non raccoglie dati in più e non usa servizi esterni.

- 16 caratteri a caso (circa 79 bit: non si indovina), senza quelli che si confondono (0/O, 1/I/L).
- Nel database c'è solo un'impronta fatta con DATA_ENC_KEY: il codice si vede una volta sola.
- Crearne uno nuovo annulla quello vecchio.
- Quando si usa, gli altri dispositivi escono e non ricevono più avvisi: il vecchio telefono può essere
  perso o in mano ad altri. Il codice resta valido, così chi lo possiede può sempre riprendersi l'accesso.
"""
import hashlib
import hmac
import os
import secrets

ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
LENGTH = 16


def new_code() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(LENGTH))
    return "-".join(raw[i:i + 4] for i in range(0, LENGTH, 4))


def fingerprint(code: str) -> str | None:
    """L'impronta del codice, senza badare a maiuscole, spazi e trattini. None se non può essere un codice."""
    raw = "".join(c for c in code.upper() if c.isalnum())
    if len(raw) != LENGTH or any(c not in ALPHABET for c in raw):
        return None
    return hmac.new(os.environ["DATA_ENC_KEY"].encode(), f"recovery:{raw}".encode(), hashlib.sha256).hexdigest()
