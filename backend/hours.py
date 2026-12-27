"""Gli orari della settimana: quando la persona può fare gli incontri e quando lo psicologo ha posto.

Il confronto lo fa questa regola, non l'IA (deciso da Stefano, 25/12/2026):
  - combacia chi ha almeno un'ora in comune con la persona;
  - se non c'è, si cerca l'orario più vicino: prima lo stesso giorno, poi i giorni accanto.

Sono abitudini della settimana ("il martedì dalle 12 alle 13"), in ora italiana, non appuntamenti:
il giorno e l'ora veri si fissano dopo, nella chat (booking.py).
"""
import re
from typing import List, Optional, Tuple

from pydantic import BaseModel, Field, field_validator, model_validator

DAYS = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"]
MIN_MINUTES = 60  # quanto basta per un incontro
MAX_BANDS = 21
MAX_SHOWN = 2  # quanti orari in comune si scrivono nella scheda


def minutes(t: str) -> int:
    return int(t[:2]) * 60 + int(t[3:])


def clock(m: int) -> str:
    return f"{m // 60:02d}:{m % 60:02d}"


class Band(BaseModel):
    day: int = Field(ge=0, le=6)  # 0 = lunedì
    start: str
    end: str

    @field_validator("start", "end")
    @classmethod
    def half_hours(cls, v: str) -> str:
        if not re.fullmatch(r"([01][0-9]|2[0-3]):(00|30)", v):
            raise ValueError("orario non valido")
        return v

    @model_validator(mode="after")
    def long_enough(self):
        if minutes(self.end) - minutes(self.start) < MIN_MINUTES:
            raise ValueError("la fascia deve durare almeno un'ora")
        return self


def merged(bands: List[Band]) -> List[Band]:
    """In ordine, con le fasce che si toccano unite: 12-13 e 13-14 diventano 12-14."""
    out: List[Band] = []
    for b in sorted(bands, key=lambda b: (b.day, b.start)):
        if out and out[-1].day == b.day and b.start <= out[-1].end:
            out[-1] = Band(day=b.day, start=out[-1].start, end=max(out[-1].end, b.end))
        else:
            out.append(b)
    return out


def label(b: Band) -> str:
    """"martedì dalle 12 alle 13:30"."""
    short = lambda t: str(int(t[:2])) + ("" if t.endswith(":00") else t[2:])  # noqa: E731
    return f"{DAYS[b.day]} dalle {short(b.start)} alle {short(b.end)}"


def in_common(wanted: List[Band], free: List[Band]) -> List[Band]:
    out = []
    for w in merged(wanted):
        for f in merged(free):
            start, end = max(minutes(w.start), minutes(f.start)), min(minutes(w.end), minutes(f.end))
            if w.day == f.day and end - start >= MIN_MINUTES:
                out.append(Band(day=w.day, start=clock(start), end=clock(end)))
    return out


def nearest(wanted: List[Band], free: List[Band]) -> Optional[Tuple[int, Band]]:
    """La fascia libera più vicina a quelle della persona, con i giorni di distanza (la domenica è accanto al lunedì)."""

    def distance(w: Band, f: Band) -> tuple:
        days = abs(w.day - f.day)
        gap = max(0, minutes(f.start) - minutes(w.end), minutes(w.start) - minutes(f.end))
        return min(days, 7 - days), gap

    pairs = [(*distance(w, f), f.day, f.start, f) for w in wanted for f in merged(free)]
    if not pairs:
        return None
    best = min(pairs, key=lambda p: p[:4])
    return best[0], best[4]


def compare(wanted: List[Band], free: List[Band], gender: str) -> Tuple[int, str]:
    """(posto in ordine, frase per la persona). 0 combacia, 1 vicino (stesso giorno), 2 non si sa, 3 un altro giorno."""
    common = in_common(wanted, free)
    if common:
        text = ", ".join(label(b) for b in common[:MAX_SHOWN])
        more = " e in altri momenti" if len(common) > MAX_SHOWN else ""
        return 0, f"È {'libera' if gender == 'donna' else 'libero'} quando puoi tu: {text}{more}."
    near = nearest(wanted, free)
    if not near:
        return 2, "Non ha ancora indicato i suoi orari liberi."
    days, band = near
    return (1 if days == 0 else 3), f"Non ha posto quando puoi tu. L'orario più vicino: {label(band)}."
