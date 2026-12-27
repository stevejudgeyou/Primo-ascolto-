"""Step 7: scelta dello psicologo.

Punteggio del PRD (decisioni di Stefano):
  +3 per ogni tema in comune
  modalità: +1 se lo psicologo la offre, -2 se no ("indifferente": nessun effetto)
  di persona nella stessa città: +1
  tariffa entro il budget: +1, sopra: -1 ("non so": nessun effetto)
Parità: più temi in comune, poi tariffa più bassa.

Prima del punteggio contano due richieste esplicite della persona: la stessa città (per chi vuole incontri
di persona) e la preferenza psicologa/psicologo. Di solito viene prima la città; con il tema "violenza subita"
viene prima la preferenza, perché per chi l'ha subita può decidere se riesce a parlarne o no.
Se la persona ha indicato quando può fare gli incontri, subito dopo la città conta chi ha posto in quegli orari
(hours.py). Chi non ha posto non sparisce: viene dopo, con l'orario più vicino, così la pagina non resta vuota.

Prudenza: proponiamo solo psicologi attivi, verificati sull'Albo e con almeno un tema in comune.
Gli psicologi "demo" sono finti e servono solo per provare l'app finché non arriva lo Step 8.
"""
import os
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

from analysis import THEMES
from hours import Band, compare

MAX_PROPOSALS = 3
VIOLENCE = "violenza subita"
assert VIOLENCE in THEMES


class Psychologist(BaseModel):
    id: str
    name: str
    gender: Literal["donna", "uomo"]
    themes: List[str]
    modes: List[Literal["online", "di persona"]]
    city: Optional[str] = None  # dove riceve di persona
    fee_eur: int = Field(ge=0, le=1000)
    hours: List[Band] = Field(default_factory=list)  # quando di solito ha posto; vuoto = non l'ha detto
    bio: str = ""
    albo_verified: bool = False
    psychotherapist: bool = False
    psychotherapist_verified: bool = False
    active: bool = True
    demo: bool = False

    @classmethod
    def from_mongo(cls, doc: dict) -> "Psychologist":
        doc = dict(doc)
        doc["id"] = str(doc.pop("_id"))
        return cls(**doc)


class Proposal(BaseModel):
    psychologist_id: str
    score: int
    shared_themes: List[str]
    reasons: List[str]
    hours_rank: Optional[int] = None  # vedi hours.compare; None se la persona non ha indicato orari


def norm_city(c: Optional[str]) -> str:
    return " ".join((c or "").lower().split())


def score(choices, p: Psychologist) -> Proposal:
    shared = [t for t in choices.themes if t in p.themes]
    points = 3 * len(shared)
    reasons: List[str] = []
    if shared:
        reasons.append("Si occupa di " + ", ".join(shared) + ".")

    # Nessun punto, come per la preferenza psicologa/psicologo: conta nell'ordine (vedi rank)
    hours_rank = None
    if choices.hours:
        hours_rank, text = compare(choices.hours, p.hours, p.gender)
        reasons.append(text)

    if choices.mode == "online":
        if "online" in p.modes:
            points += 1
            reasons.append("Fa sedute online.")
        else:
            points -= 2
            reasons.append("Non fa sedute online.")
    elif choices.mode == "di persona":
        if "di persona" in p.modes:
            points += 1
            if norm_city(p.city) and norm_city(p.city) == norm_city(choices.city):
                points += 1
                reasons.append(f"Riceve di persona a {p.city}.")
            else:
                reasons.append(f"Riceve di persona, ma a {p.city or 'un’altra città'}.")
        else:
            points -= 2
            reasons.append("Fa solo sedute online.")

    if choices.max_budget_eur is not None:
        if p.fee_eur <= choices.max_budget_eur:
            points += 1
            reasons.append(f"La tariffa ({p.fee_eur} € a seduta) è entro il tuo budget.")
        else:
            points -= 1
            reasons.append(f"La tariffa ({p.fee_eur} € a seduta) è sopra il tuo budget.")

    # Nessun punto: la preferenza conta nell'ordine (vedi rank). Se non è rispettata, la persona lo legge.
    if choices.gender != "indifferente":
        who = "una psicologa" if p.gender == "donna" else "uno psicologo"
        wanted = "una psicologa" if choices.gender == "donna" else "uno psicologo"
        reasons.append(f"È {who}, come preferivi." if p.gender == choices.gender else f"È {who}: avevi indicato {wanted}.")

    return Proposal(psychologist_id=p.id, score=points, shared_themes=shared, reasons=reasons, hours_rank=hours_rank)


def rank(choices, psychologists: List[Psychologist]) -> List[Proposal]:
    by_id = {p.id: p for p in psychologists}
    eligible = [p for p in psychologists if p.active and p.albo_verified]
    proposals = [score(choices, p) for p in eligible]
    proposals = [pr for pr in proposals if pr.shared_themes]

    def key(pr: Proposal):
        p = by_id[pr.psychologist_id]
        gender_miss = 0 if choices.gender in ("indifferente", p.gender) else 1
        # Chi vuole incontri di persona vede prima chi riceve nella sua città, anche con meno temi in comune
        # (deciso da Stefano, 23/12/2026)
        same_city = "di persona" in p.modes and norm_city(p.city) != "" and norm_city(p.city) == norm_city(choices.city)
        far = choices.mode == "di persona" and not same_city
        hours = pr.hours_rank or 0
        first = (gender_miss, far, hours) if VIOLENCE in choices.themes else (far, hours, gender_miss)
        return (*first, -pr.score, -len(pr.shared_themes), p.fee_eur, p.id)

    return sorted(proposals, key=key)[:MAX_PROPOSALS]


def psychologist_public(p: Psychologist) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "gender": p.gender,
        "themes": p.themes,
        "modes": p.modes,
        "city": p.city,
        "fee_eur": p.fee_eur,
        "bio": p.bio,
        "albo_verified": p.albo_verified,
        # Solo se controllato sull'Albo. Non dà punti: è un'informazione per scegliere
        "psychotherapist": p.psychotherapist and p.psychotherapist_verified,
        "demo": p.demo,
    }


# ---------- Psicologi di prova (finti) ----------
def _demo(i, name, gender, themes, modes, city, fee, bio, hours):
    assert all(t in THEMES for t in themes), themes
    return {
        "_id": f"demo-{i:02d}",
        "name": name,
        "gender": gender,
        "themes": themes,
        "modes": modes,
        "city": city,
        "fee_eur": fee,
        "bio": bio,
        "hours": [{"day": d, "start": s, "end": e} for days, s, e in hours for d in days],
        "albo_verified": True,
        "psychotherapist": i in (1, 5),
        "psychotherapist_verified": i in (1, 5),
        "active": True,
        "demo": True,
    }


DEMO_PSYCHOLOGISTS = [
    _demo(1, "Dott.ssa Giulia Demo", "donna", ["ansia e preoccupazioni", "sonno", "stress da lavoro o studio"],
          ["online", "di persona"], "Bologna", 60, "Profilo di prova. Lavora con ansia, stress e sonno.",
          [((0, 2), "09:00", "13:00"), ((1,), "12:00", "15:00")]),
    _demo(2, "Dott. Marco Demo", "uomo", ["ansia e preoccupazioni", "stress da lavoro o studio", "autostima"],
          ["online"], None, 50, "Profilo di prova. Solo online.",
          [((0, 1, 2, 3), "18:00", "21:00")]),
    _demo(3, "Dott.ssa Sara Demo", "donna", ["relazione di coppia", "famiglia", "sessualità"],
          ["online", "di persona"], "Milano", 70, "Profilo di prova. Coppia e famiglia.",
          [((1, 3), "14:00", "19:00")]),
    _demo(4, "Dott. Luca Demo", "uomo", ["sonno", "umore basso e tristezza", "lutto e perdite"],
          ["di persona"], "Bologna", 55, "Profilo di prova. Solo di persona.",
          [((0, 4), "15:00", "19:00")]),
    _demo(5, "Dott.ssa Elena Demo", "donna", ["eventi difficili del passato", "violenza subita", "ansia e preoccupazioni"],
          ["online", "di persona"], "Roma", 65, "Profilo di prova. Traumi ed eventi difficili.",
          [((1, 3), "10:00", "13:00"), ((2,), "17:00", "20:00")]),
    _demo(6, "Dott. Paolo Demo", "uomo", ["dipendenze", "rabbia e conflitti", "famiglia"],
          ["online", "di persona"], "Torino", 45, "Profilo di prova. Dipendenze e conflitti.",
          [((5,), "09:00", "13:00"), ((3,), "18:00", "21:00")]),
    _demo(7, "Dott.ssa Chiara Demo", "donna", ["alimentazione e corpo", "autostima", "identità e orientamento"],
          ["online"], None, 60, "Profilo di prova. Solo online.",
          [((0, 2, 4), "12:00", "16:00")]),
    _demo(8, "Dott. Andrea Demo", "uomo", ["solitudine e relazioni sociali", "cambiamenti di vita", "figli e genitorialità"],
          ["online", "di persona"], "Napoli", 40, "Profilo di prova. Cambiamenti e relazioni.",
          [((1, 4), "09:00", "12:00")]),
    _demo(9, "Dott.ssa Agata Demo", "donna", ["ansia e preoccupazioni", "sonno", "stress da lavoro o studio", "autostima", "relazione di coppia"],
          ["online", "di persona"], "Catania", 55, "Profilo di prova. Ansia, sonno e relazioni.",
          [((1, 3), "12:00", "14:00"), ((2,), "15:00", "20:00")]),
]


def seed_demo_enabled() -> bool:
    return os.environ.get("SEED_DEMO_PSYCHOLOGISTS", "false").lower() in ("1", "true", "yes")


async def seed_demo(db) -> None:
    for d in DEMO_PSYCHOLOGISTS:
        await db.psychologists.replace_one({"_id": d["_id"]}, d, upsert=True)
