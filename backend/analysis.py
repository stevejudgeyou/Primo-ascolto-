"""Step 5: analisi IA del racconto confermato.

Il modello riceve SOLO le parti tenute in "Rileggi" (testo corretto dalla persona), con id e minuto.
Non riceve il nome della persona né altri dati. Istruzioni: prompts/analisi_v1.md (approvate da Stefano).

Dopo la risposta il server controlla tutto da solo, senza fidarsi del modello:
- ogni citazione deve comparire davvero nella parte indicata (confronto senza maiuscole, accenti e
  punteggiatura); se no la voce resta visibile con found=False e non conta per la scelta;
- i temi fuori dall'elenco vengono scartati;
- il rischio finale è il più alto tra quello delle parole chiave e quello del modello (può solo salire).

Fornitori (ANALYSIS_PROVIDER): "mistral" (Mistral Large 3, UE, ~mezzo centesimo a racconto) o "fake"
(gratis, per sviluppo e test).
"""
import json
import os
import re
import unicodedata
from pathlib import Path
from typing import Any, List, Literal, Optional

import httpx
from pydantic import BaseModel

PROMPT_VERSION = "analisi_v1"
PROMPT = (Path(__file__).parent / "prompts" / f"{PROMPT_VERSION}.md").read_text(encoding="utf-8")

THEMES = [
    "ansia e preoccupazioni",
    "umore basso e tristezza",
    "stress da lavoro o studio",
    "relazione di coppia",
    "famiglia",
    "figli e genitorialità",
    "lutto e perdite",
    "sonno",
    "autostima",
    "alimentazione e corpo",
    "dipendenze",
    "eventi difficili del passato",
    "solitudine e relazioni sociali",
    "sessualità",
    "identità e orientamento",
    "cambiamenti di vita",
    "rabbia e conflitti",
    "violenza subita",
]

# Gli stessi temi raggruppati, per la schermata in cui la persona li sceglie
THEME_GROUPS = [
    {"title": "Come mi sento", "themes": ["ansia e preoccupazioni", "umore basso e tristezza", "autostima", "rabbia e conflitti",
                                          "identità e orientamento"]},
    {"title": "Le mie relazioni", "themes": ["relazione di coppia", "famiglia", "figli e genitorialità",
                                             "solitudine e relazioni sociali", "sessualità"]},
    {"title": "Cosa ho vissuto", "themes": ["eventi difficili del passato", "violenza subita", "lutto e perdite", "cambiamenti di vita"]},
    {"title": "La vita di ogni giorno", "themes": ["stress da lavoro o studio", "sonno", "alimentazione e corpo", "dipendenze"]},
]
RISK_LEVELS = ["nessuno", "da verificare", "alto"]
MODES = ["online", "di persona", "indifferente"]


class AnalysisError(Exception):
    pass


# ---------- Risultato verificato (quello che salviamo) ----------
class Cited(BaseModel):
    text: str  # la frase, il tema o la domanda
    part: Optional[int] = None
    start_s: Optional[float] = None
    quote: str = ""
    found: bool = False  # la citazione c'è davvero nella parte indicata?


class Preferences(BaseModel):
    mode: Optional[Cited] = None  # text = online | di persona | indifferente
    city: Optional[Cited] = None
    max_budget_eur: Optional[float] = None
    max_budget: Optional[Cited] = None
    about_psychologist: List[Cited] = []


class AnalysisResult(BaseModel):
    summary: List[Cited] = []
    themes: List[Cited] = []
    preferences: Preferences = Preferences()
    risk_level: Literal["nessuno", "da verificare", "alto"] = "nessuno"
    model_risk_level: Literal["nessuno", "da verificare", "alto"] = "nessuno"
    risk_notes: List[Cited] = []
    questions: List[Cited] = []
    citations_not_found: int = 0


class Analysis(BaseModel):
    status: Literal["pending", "done", "error"]
    provider: str
    model: Optional[str] = None
    prompt_version: str = PROMPT_VERSION
    result: Optional[AnalysisResult] = None
    error: Optional[str] = None
    requested_at: str
    finished_at: Optional[str] = None


# ---------- Verifica delle citazioni ----------
def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", (text or "").lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[^\w\s]", " ", text)
    return " ".join(text.split())


def quote_found(quote: str, part_text: str) -> bool:
    q = normalize(quote)
    return bool(q) and f" {q} " in f" {normalize(part_text)} "


def provider_name() -> str:
    return os.environ.get("ANALYSIS_PROVIDER", "mistral").strip().lower()


def build_user_message(parts: List[dict]) -> str:
    lines = ["Ecco il racconto, diviso in parti. Rispondi solo con il JSON richiesto.", ""]
    for p in parts:
        m, s = divmod(int(p["start_s"]), 60)
        lines.append(f'[parte {p["idx"]} · minuto {m:02d}:{s:02d}] {p["text"]}')
    return "\n".join(lines)


async def call_model(parts: List[dict]) -> tuple[str, dict]:
    provider = provider_name()
    if provider == "fake":
        return "fake", _fake_output(parts)
    if provider == "mistral":
        return await _call_mistral(parts)
    raise AnalysisError(f"Fornitore di analisi sconosciuto: {provider}")


async def _call_mistral(parts: List[dict]) -> tuple[str, dict]:
    key = os.environ.get("MISTRAL_API_KEY")
    if not key:
        raise AnalysisError("Manca MISTRAL_API_KEY")
    model = os.environ.get("MISTRAL_ANALYSIS_MODEL", "mistral-large-latest")
    async with httpx.AsyncClient(timeout=httpx.Timeout(180, connect=20)) as http:
        res = await http.post(
            "https://api.mistral.ai/v1/chat/completions",
            headers={"Authorization": f"Bearer {key}"},
            json={
                "model": model,
                "temperature": 0,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": PROMPT},
                    {"role": "user", "content": build_user_message(parts)},
                ],
            },
        )
    if res.status_code != 200:
        raise AnalysisError(f"Mistral ha risposto {res.status_code}: {res.text[:300]}")
    body = res.json()
    try:
        return body.get("model") or model, json.loads(response_text(body["choices"][0]["message"]["content"]))
    except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
        raise AnalysisError("La risposta del modello non è JSON valido") from exc


def response_text(content: Any) -> str:
    """Il testo della risposta, senza il "ragionamento" del modello.

    I modelli che ragionano (come Mistral Large 3 oggi) non restituiscono una stringa ma una lista di pezzi:
    {"type": "thinking", ...} con il ragionamento e {"type": "text", "text": ...} con la risposta vera.
    Teniamo solo i pezzi di testo. Togliamo anche l'eventuale cornice ```json ... ```.
    """
    if isinstance(content, list):
        content = "".join(c.get("text") or "" for c in content if isinstance(c, dict) and c.get("type") == "text")
    if not isinstance(content, str):
        raise TypeError("contenuto della risposta non riconosciuto")
    text = content.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1] if "\n" in text else ""
        text = text.rsplit("```", 1)[0]
    return text.strip()


def _fake_output(parts: List[dict]) -> dict:
    """Uscita finta ma realistica: una frase per parte, citando le prime parole."""
    summary, themes = [], []
    for p in parts:
        quote = " ".join(p["text"].split()[:5])
        summary.append({"frase": f"La persona dice: «{quote}…»", "parte": p["idx"], "citazione": quote})
        if "dorm" in p["text"].lower() and not themes:
            themes.append({"tema": "sonno", "parte": p["idx"], "citazione": quote})
    return {
        "sintesi": summary,
        "temi": themes,
        "preferenze": {"modalita": None, "citta": None, "budget_massimo_euro": None, "sullo_psicologo": []},
        "rischio": {"livello": "nessuno", "note": []},
        "domande_da_esplorare": [],
    }


# ---------- Dal JSON del modello al risultato verificato ----------
def verify(raw: Any, parts: List[dict], keyword_risk: bool) -> AnalysisResult:
    by_idx = {p["idx"]: p for p in parts}
    missing = 0

    def cited(item: Any, text_key: str) -> Optional[Cited]:
        nonlocal missing
        if not isinstance(item, dict):
            return None
        text = str(item.get(text_key) or "").strip()
        if not text:
            return None
        try:
            idx = int(item.get("parte"))
        except (TypeError, ValueError):
            idx = None
        quote = str(item.get("citazione") or "").strip()
        part = by_idx.get(idx)
        found = bool(part) and quote_found(quote, part["text"])
        if not found:
            missing += 1
        return Cited(text=text, part=idx, start_s=part["start_s"] if part else None, quote=quote, found=found)

    def cited_list(items: Any, text_key: str, limit: int = 50) -> List[Cited]:
        out = [c for c in (cited(i, text_key) for i in (items if isinstance(items, list) else [])) if c]
        return out[:limit]

    raw = raw if isinstance(raw, dict) else {}
    themes = [t for t in cited_list(raw.get("temi"), "tema") if t.text.lower() in THEMES]
    for t in themes:
        t.text = t.text.lower()

    prefs_raw = raw.get("preferenze") if isinstance(raw.get("preferenze"), dict) else {}
    mode = cited(prefs_raw.get("modalita"), "valore")
    if mode and mode.text.lower() not in MODES:
        mode = None
    city_raw = prefs_raw.get("citta")
    if isinstance(city_raw, str) and city_raw.strip():
        city_raw = {"valore": city_raw}
    city = cited(city_raw, "valore")
    budget_raw = prefs_raw.get("budget_massimo_euro")
    budget, budget_cited = None, None
    if isinstance(budget_raw, dict):
        budget_cited = cited(budget_raw, "valore")
        budget_raw = budget_raw.get("valore")
    try:
        budget = float(budget_raw) if budget_raw is not None else None
    except (TypeError, ValueError):
        budget = None

    risk_raw = raw.get("rischio") if isinstance(raw.get("rischio"), dict) else {}
    model_level = str(risk_raw.get("livello") or "nessuno").lower()
    if model_level not in RISK_LEVELS:
        model_level = "da verificare"  # risposta strana sul rischio: meglio verificare
    keyword_level = "alto" if keyword_risk else "nessuno"
    final_level = max(model_level, keyword_level, key=RISK_LEVELS.index)

    result = AnalysisResult(
        summary=cited_list(raw.get("sintesi"), "frase"),
        themes=themes,
        preferences=Preferences(
            mode=mode,
            city=city,
            max_budget_eur=budget,
            max_budget=budget_cited,
            about_psychologist=cited_list(prefs_raw.get("sullo_psicologo"), "frase", 10),
        ),
        risk_level=final_level,
        model_risk_level=model_level,
        risk_notes=cited_list(risk_raw.get("note"), "frase"),  # mai nascoste, anche senza citazione
        questions=cited_list(raw.get("domande_da_esplorare"), "domanda", 5),
    )
    result.citations_not_found = missing
    return result
