"""Step 3: trascrizione del racconto audio in parti brevi, ognuna con il minuto in cui inizia.

Fornitori (variabile TRANSCRIBE_PROVIDER):
- "mistral" (predefinito): Voxtral di Mistral AI, azienda europea. Costa circa 0,003 $ al minuto
  (un racconto di 15 minuti ~ 5 centesimi). Serve MISTRAL_API_KEY.
- "openai": whisper-1 di OpenAI (USA), per il confronto previsto dal PRD. Serve OPENAI_API_KEY.
- "fake": nessuna chiamata esterna e nessun costo; restituisce un testo di prova. Per sviluppo e test.

Per i racconti scritti non serve trascrivere: le parti scritte sono già le parti del racconto.
"""
import logging
import os
import re
from datetime import datetime, timezone
from typing import List, Literal, Optional

import httpx
from pydantic import BaseModel

logger = logging.getLogger(__name__)

# Una parte breve = una o poche frasi
MAX_PART_CHARS = 220
MAX_PART_SENTENCES = 2


class TranscriptPart(BaseModel):
    idx: int
    start_s: float
    end_s: float
    text: str


class Transcript(BaseModel):
    status: Literal["pending", "done", "error"]
    provider: str
    model: Optional[str] = None
    parts: List[TranscriptPart] = []
    error: Optional[str] = None
    requested_at: str
    finished_at: Optional[str] = None


class Segment(BaseModel):
    start: float
    end: float
    text: str


class TranscriptionError(Exception):
    pass


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def provider_name() -> str:
    return os.environ.get("TRANSCRIBE_PROVIDER", "mistral").strip().lower()


_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")


def split_into_parts(segments: List[Segment]) -> List[TranscriptPart]:
    """Trasforma i segmenti del fornitore in parti brevi.

    I segmenti lunghi vengono divisi per frasi e il tempo viene distribuito in proporzione ai caratteri;
    i pezzi molto corti (meno di 3 parole) vengono uniti al successivo. Ogni parte conserva il secondo di inizio.
    """
    pieces: List[Segment] = []
    for seg in segments:
        text = " ".join(seg.text.split())
        if not text:
            continue
        sentences = [s for s in _SENTENCE_END.split(text) if s]
        groups: List[str] = []
        for s in sentences:
            if groups and len(groups[-1]) + 1 + len(s) <= MAX_PART_CHARS and _count_sentences(groups[-1]) < MAX_PART_SENTENCES:
                groups[-1] = f"{groups[-1]} {s}"
            else:
                groups.append(s)
        total = sum(len(g) for g in groups) or 1
        duration = max(0.0, seg.end - seg.start)
        t = seg.start
        for g in groups:
            d = duration * len(g) / total
            pieces.append(Segment(start=t, end=t + d, text=g))
            t += d

    merged: List[Segment] = []
    for p in pieces:
        if merged and len(merged[-1].text.split()) < 3:
            last = merged[-1]
            merged[-1] = Segment(start=last.start, end=p.end, text=f"{last.text} {p.text}")
        else:
            merged.append(p)

    return [
        TranscriptPart(idx=i, start_s=round(p.start, 2), end_s=round(p.end, 2), text=p.text) for i, p in enumerate(merged)
    ]


def _count_sentences(text: str) -> int:
    return len([s for s in _SENTENCE_END.split(text) if s])


async def transcribe(audio: bytes, mime: str, duration_s: float) -> tuple[str, List[Segment]]:
    """Ritorna (modello usato, segmenti con tempi). Solleva TranscriptionError se qualcosa va storto."""
    provider = provider_name()
    if provider == "fake":
        return "fake", _fake_segments(duration_s)
    if provider == "mistral":
        return await _transcribe_mistral(audio, mime)
    if provider == "openai":
        return await _transcribe_openai(audio, mime)
    raise TranscriptionError(f"Fornitore di trascrizione sconosciuto: {provider}")


def _filename(mime: str) -> str:
    ext = {"audio/webm": "webm", "audio/mp4": "m4a", "audio/m4a": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav"}.get(
        mime.split(";")[0], "m4a"
    )
    return f"racconto.{ext}"


async def _transcribe_mistral(audio: bytes, mime: str) -> tuple[str, List[Segment]]:
    key = os.environ.get("MISTRAL_API_KEY")
    if not key:
        raise TranscriptionError("Manca MISTRAL_API_KEY")
    model = os.environ.get("MISTRAL_TRANSCRIBE_MODEL", "voxtral-mini-transcribe-3")
    async with httpx.AsyncClient(timeout=httpx.Timeout(600, connect=20)) as http:
        res = await http.post(
            "https://api.mistral.ai/v1/audio/transcriptions",
            headers={"Authorization": f"Bearer {key}"},
            data={"model": model, "language": "it", "timestamp_granularities": "segment"},
            files={"file": (_filename(mime), audio, mime)},
        )
    if res.status_code != 200:
        raise TranscriptionError(f"Mistral ha risposto {res.status_code}: {res.text[:300]}")
    body = res.json()
    return model, [Segment(start=s["start"], end=s["end"], text=s["text"]) for s in body.get("segments") or []] or _whole(body)


async def _transcribe_openai(audio: bytes, mime: str) -> tuple[str, List[Segment]]:
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise TranscriptionError("Manca OPENAI_API_KEY")
    model = os.environ.get("OPENAI_TRANSCRIBE_MODEL", "whisper-1")
    async with httpx.AsyncClient(timeout=httpx.Timeout(600, connect=20)) as http:
        res = await http.post(
            "https://api.openai.com/v1/audio/transcriptions",
            headers={"Authorization": f"Bearer {key}"},
            data={"model": model, "language": "it", "response_format": "verbose_json", "timestamp_granularities[]": "segment"},
            files={"file": (_filename(mime), audio, mime)},
        )
    if res.status_code != 200:
        raise TranscriptionError(f"OpenAI ha risposto {res.status_code}: {res.text[:300]}")
    body = res.json()
    return model, [Segment(start=s["start"], end=s["end"], text=s["text"]) for s in body.get("segments") or []] or _whole(body)


def _whole(body: dict) -> List[Segment]:
    """Se il fornitore non restituisce segmenti, tutto il testo diventa un unico segmento da 0."""
    text = (body.get("text") or "").strip()
    return [Segment(start=0, end=0, text=text)] if text else []


def _fake_segments(duration_s: float) -> List[Segment]:
    lines = [
        # Lo legge chi prova l'app: deve capire che non sono le sue parole. Niente frasi di pericolo (vedi risk.py)
        "Racconto inventato: nella versione di prova la tua voce non viene trascritta.",
        "Da qualche mese dormo male e la mattina mi sveglio senza energie.",
        "Al lavoro sono sempre in ansia, e a casa non riesco a parlarne con nessuno.",
    ]
    step = max(duration_s, 3) / len(lines)
    return [Segment(start=i * step, end=(i + 1) * step, text=t) for i, t in enumerate(lines)]
