"""Cifratura del racconto nel database (revisione di sicurezza, dicembre 2026).

Il testo scritto, la trascrizione, la rilettura e il risultato dell'analisi IA sono i dati più delicati
dell'app: nel database si salvano cifrati con la stessa chiave dei dati della persona e della chat
(DATA_ENC_KEY). Struttura e date restano leggibili, così le ricerche del server funzionano ancora;
solo le parole della persona diventano illeggibili senza la chiave.

Un valore cifrato inizia con "enc1:". I racconti salvati prima di questa modifica sono ancora in chiaro:
si leggono lo stesso e il controllo notturno (retention.py) li cifra.
"""
import copy
import json
import os
from functools import lru_cache
from typing import Any

from cryptography.fernet import Fernet

PREFIX = "enc1:"


@lru_cache(maxsize=1)
def _fernet() -> Fernet:
    return Fernet(os.environ["DATA_ENC_KEY"].encode())


def is_sealed(value: Any) -> bool:
    return isinstance(value, str) and value.startswith(PREFIX)


def seal(text: str) -> str:
    """Cifra un testo (se è già cifrato lo lascia com'è)."""
    if is_sealed(text):
        return text
    return PREFIX + _fernet().encrypt(text.encode("utf-8")).decode()


def unseal(value: Any) -> Any:
    """Decifra un testo cifrato; un testo vecchio ancora in chiaro torna com'è."""
    if not is_sealed(value):
        return value
    return _fernet().decrypt(value[len(PREFIX):].encode()).decode("utf-8")


def seal_obj(obj: Any) -> Any:
    """Cifra un oggetto intero (es. il risultato dell'analisi) in un solo testo."""
    if obj is None or is_sealed(obj):
        return obj
    return seal(json.dumps(obj, ensure_ascii=False))


def unseal_obj(value: Any) -> Any:
    if not is_sealed(value):
        return value
    return json.loads(unseal(value))


# ---------- il racconto: quali campi si cifrano ----------
def _map_parts(parts, keys, fn):
    for p in parts or []:
        for k in keys:
            if p.get(k) is not None:
                p[k] = fn(p[k])


def _apply(doc: dict, text_fn, obj_fn) -> dict:
    out = copy.deepcopy(doc)
    _map_parts(out.get("text_parts"), ("text",), text_fn)
    if out.get("transcript"):
        _map_parts(out["transcript"].get("parts"), ("text",), text_fn)
    if out.get("review"):
        _map_parts(out["review"].get("parts"), ("original", "text"), text_fn)
    if out.get("analysis") and out["analysis"].get("result") is not None:
        out["analysis"]["result"] = obj_fn(out["analysis"]["result"])
    if out.get("safety"):
        out["safety"]["answer"] = text_fn(out["safety"]["answer"])
    return out


def open_session_doc(doc: dict) -> dict:
    """Documento letto dal database -> testo in chiaro (solo in memoria)."""
    return _apply(doc, unseal, unseal_obj)


def seal_session_doc(doc: dict) -> dict:
    """Documento in chiaro -> documento con il testo cifrato (per salvarlo)."""
    return _apply(doc, seal, seal_obj)


def _has_plain(doc: dict) -> bool:
    found = []

    def check(v):
        found.append(not is_sealed(v))
        return v

    _apply(doc, check, check)
    return any(found)


async def seal_legacy_sessions(db) -> int:
    """Cifra i racconti salvati prima di questa modifica. Restituisce quanti ne ha cifrati."""
    n = 0
    fields = {"text_parts": 1, "transcript": 1, "review": 1, "analysis": 1}
    async for doc in db.sessions.find({}, fields):
        if not _has_plain(doc):
            continue
        sealed = seal_session_doc(doc)
        update = {k: sealed[k] for k in fields if k in sealed}
        # Solo se nel frattempo nessuno ha cambiato il racconto
        await db.sessions.update_one({"_id": doc["_id"], **{k: doc[k] for k in update}}, {"$set": update})
        n += 1
    return n
