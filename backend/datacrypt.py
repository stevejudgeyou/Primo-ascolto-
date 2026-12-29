"""Cifratura del racconto nel database (revisione di sicurezza, dicembre 2026).

Il testo scritto, la trascrizione, la rilettura e il risultato dell'analisi IA sono i dati più delicati
dell'app: nel database si salvano cifrati con la stessa chiave dei dati della persona e della chat
(DATA_ENC_KEY). Lo stesso vale per i temi scelti, i motivi delle proposte e il tipo di pericolo trovato
(anche nei messaggi della chat): "violenza subita" o "suicidio" dicono già molto di una persona. Lo stesso per il nome
scelto, la città, il budget e il motivo scritto dallo psicologo che rifiuta. Struttura e date restano leggibili, così le ricerche del server funzionano ancora;
solo le parole della persona diventano illeggibili senza la chiave.

Un valore cifrato è "enc1:" seguito da un codice Fernet. Il solo inizio non basta per riconoscerlo: chiunque può
scrivere "enc1:" nel racconto. Per questo seal() cifra sempre, qualunque testo riceva. I racconti salvati prima di questa modifica sono ancora in chiaro:
si leggono lo stesso e il controllo notturno (retention.py) li cifra.
"""
import copy
import json
import logging
import os
import re
from functools import lru_cache
from typing import Any

from cryptography.fernet import Fernet

logger = logging.getLogger(__name__)

PREFIX = "enc1:"
# Un codice Fernet comincia sempre così ed è lungo almeno 100 caratteri
_SEALED = re.compile(re.escape(PREFIX) + r"gAAAAA[A-Za-z0-9_-]{92,}={0,2}")


@lru_cache(maxsize=1)
def _fernet() -> Fernet:
    return Fernet(os.environ["DATA_ENC_KEY"].encode())


def is_sealed(value: Any) -> bool:
    return isinstance(value, str) and _SEALED.fullmatch(value) is not None


def seal(text: str) -> str:
    """Cifra un testo in chiaro. Sempre, anche se sembra già cifrato: può averlo scritto la persona."""
    return PREFIX + _fernet().encrypt(text.encode("utf-8")).decode()


def unseal(value: Any) -> Any:
    """Decifra un testo cifrato; un testo vecchio ancora in chiaro torna com'è."""
    if not is_sealed(value):
        return value
    return _fernet().decrypt(value[len(PREFIX):].encode()).decode("utf-8")


def seal_obj(obj: Any) -> Any:
    """Cifra un oggetto intero (es. il risultato dell'analisi) in un solo testo."""
    if obj is None:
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
    # Una lista resta una lista: così "c'è un pericolo?" si può ancora cercare nel database
    for f in out.get("risk_flags") or []:
        f["categories"] = [text_fn(c) for c in f["categories"]]
    if out.get("choices"):
        for k in ("themes", "hours"):
            if out["choices"].get(k):
                out["choices"][k] = obj_fn(out["choices"][k])
        if out["choices"].get("city"):
            out["choices"]["city"] = text_fn(out["choices"]["city"])
        if out["choices"].get("max_budget_eur") is not None:
            out["choices"]["max_budget_eur"] = obj_fn(out["choices"]["max_budget_eur"])
    for p in (out.get("match") or {}).get("proposals") or []:
        for k in ("shared_themes", "reasons"):
            p[k] = obj_fn(p[k])
    if (out.get("match") or {}).get("decline_reason"):
        out["match"]["decline_reason"] = text_fn(out["match"]["decline_reason"])
    if out.get("booking"):
        out["booking"]["data"] = obj_fn(out["booking"]["data"])
    if out.get("safety"):
        out["safety"]["answer"] = text_fn(out["safety"]["answer"])
    return out


def open_session_doc(doc: dict) -> dict:
    """Documento letto dal database -> testo in chiaro (solo in memoria)."""
    return _apply(doc, unseal, unseal_obj)


def seal_session_doc(doc: dict) -> dict:
    """Documento in chiaro -> documento con il testo cifrato (per salvarlo)."""
    return _apply(doc, seal, seal_obj)


def _seal_plain(doc: dict) -> dict:
    """Come seal_session_doc, per un documento del database in cui una parte può essere già cifrata."""
    return _apply(doc, lambda v: v if is_sealed(v) else seal(v), lambda v: v if is_sealed(v) else seal_obj(v))


def bare_session_doc(doc: dict) -> dict:
    """Il racconto senza le parti cifrate: basta per cancellarlo anche quando il testo non si riesce a leggere."""
    out = {k: v for k, v in doc.items() if k not in ("text_parts", "transcript", "review", "analysis", "risk_flags", "choices", "booking", "safety")}
    if out.get("match"):
        out["match"] = {**out["match"], "proposals": [], "decline_reason": None}
    return out


# ---------- la persona: il nome scelto, anche quando lo usa per firmare ----------
def _apply_consent(consent: dict | None, fn) -> dict | None:
    typed = ((consent or {}).get("signature") or {}).get("typed_name")
    return {**consent, "signature": {**consent["signature"], "typed_name": fn(typed)}} if typed else consent


def seal_consent(consent: dict | None) -> dict | None:
    return _apply_consent(consent, seal)


def _apply_person(doc: dict, fn) -> dict:
    return {**doc, "alias": fn(doc["alias"]), "consent": _apply_consent(doc.get("consent"), fn)}


def open_person_doc(doc: dict) -> dict:
    return _apply_person(doc, unseal)


def seal_person_doc(doc: dict) -> dict:
    return _apply_person(doc, seal)


async def seal_legacy_persons(db) -> int:
    """Cifra i nomi salvati prima di questa modifica. Restituisce quante persone ha aggiornato."""
    n = 0
    async for doc in db.persons.find({}, {"alias": 1, "consent": 1}):
        try:
            sealed = _apply_person(doc, lambda v: v if is_sealed(v) else seal(v))
            if sealed == {"consent": None, **doc}:
                continue
            # Solo se nel frattempo non è cambiato niente (es. la firma del consenso)
            old = {"alias": doc["alias"], "consent": doc.get("consent")}
            await db.persons.update_one({"_id": doc["_id"], **old}, {"$set": {k: sealed[k] for k in old}})
            n += 1
        except Exception:  # noqa: BLE001 - una persona con un problema non ferma le altre
            logger.exception("Nome della persona %s non cifrato", doc["_id"])
    return n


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
    fields = {k: 1 for k in ("text_parts", "transcript", "review", "analysis", "safety", "risk_flags", "choices", "match")}
    async for doc in db.sessions.find({}, fields):
        try:
            if not _has_plain(doc):
                continue
            sealed = _seal_plain(doc)
            update = {k: sealed[k] for k in fields if k in sealed}
            # Solo se nel frattempo nessuno ha cambiato il racconto
            await db.sessions.update_one({"_id": doc["_id"], **{k: doc[k] for k in update}}, {"$set": update})
            n += 1
        except Exception:  # noqa: BLE001 - un racconto con un problema non ferma gli altri
            logger.exception("Racconto %s non cifrato", doc["_id"])
    # Anche il tipo di pericolo segnato sui messaggi della chat
    async for m in db.messages.find({"risk.0": {"$exists": True}}, {"risk": 1}):
        if not all(is_sealed(r) for r in m["risk"]):
            await db.messages.update_one({"_id": m["_id"]}, {"$set": {"risk": [r if is_sealed(r) else seal(r) for r in m["risk"]]}})
            n += 1
    return n
