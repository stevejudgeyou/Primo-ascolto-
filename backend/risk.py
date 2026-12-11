"""Controllo del pericolo (suicidio, autolesionismo, violenza) sul testo ORIGINALE del racconto.

Regola del PRD: una parola chiave mostra sempre la schermata di emergenza; il modello di IA (Step 5)
potrà solo alzare il livello, mai abbassarlo. Il controllo avviene a ogni parte scritta inviata e
all'arrivo della trascrizione, prima di "Rileggi": quello che la persona toglie dopo resta segnalato.

ATTENZIONE: l'elenco è un punto di partenza scritto da uno sviluppatore. Va rivisto da uno psicologo.
Meglio un falso allarme in più che un pericolo non visto.
"""
import re
import unicodedata
from typing import List

# Espressioni già normalizzate (minuscole, senza accenti). \b = confine di parola.
RISK_PATTERNS = {
    "suicidio": [
        r"suicid\w*",
        r"(uccider|ammazzar|togliermi la vita|levarmi la vita)\w*",
        r"\bfarla finita\b",
        r"\bfarmi fuori\b",
        r"\b(voglio|vorrei|preferirei) morire\b",
        r"\bnon (voglio|vorrei) piu vivere\b",
        r"\bnon ha (piu )?senso vivere\b",
        r"\bmeglio se (fossi|ero) mort[oa]\b",
        r"\bbuttarmi (giu|dal|sotto)\b",
        r"\bpasticche per (morire|non svegliarmi)\b",
        r"\bnon svegliarmi piu\b",
    ],
    "autolesionismo": [
        r"autolesion\w*",
        r"\bmi (taglio|tagliavo|sono tagliat[oa])\b",
        r"\btagliarmi\b",
        r"\b(farmi|mi faccio|mi sono fatt[oa]) del male\b",
        r"\bmi brucio\b",
    ],
    "violenza": [
        r"\bmi (picchia|picchiava|ha picchiat[oa]|mena|menava|ha menat[oa])\b",
        r"\bmi (minaccia|minacciava|ha minacciat[oa])\b",
        r"\b(violenza|violenze|abus\w*|stupr\w*|maltratt\w*)\b",
        r"\b(ucciderlo|ucciderla|ammazzarlo|ammazzarla|ucciderli|ammazzarli)\b",
        r"\bho paura (di|che) (lui|lei|mio marito|mia moglie|il mio compagno|la mia compagna)\b",
    ],
}

_COMPILED = [(cat, re.compile(p)) for cat, ps in RISK_PATTERNS.items() for p in ps]


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[^\w\s]", " ", text)
    return " ".join(text.split())


def detect(text: str) -> List[str]:
    """Ritorna le categorie di pericolo trovate (vuota se niente)."""
    norm = normalize(text)
    found: List[str] = []
    for cat, rx in _COMPILED:
        if cat not in found and rx.search(norm):
            found.append(cat)
    return found
