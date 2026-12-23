"""Controllo del pericolo (suicidio, autolesionismo, violenza) sul testo ORIGINALE del racconto.

Regola del PRD: una parola chiave mostra sempre la schermata di emergenza; il modello di IA (Step 5)
potrà solo alzare il livello, mai abbassarlo. Il controllo avviene a ogni parte scritta inviata e
all'arrivo della trascrizione, prima di "Rileggi": quello che la persona toglie dopo resta segnalato.

ATTENZIONE: l'elenco è un punto di partenza (ampliato il 22/12/2026) e va rivisto da uno psicologo.
Le frasi che deve riconoscere, e quelle che non devono dare allarme, sono in tests/risk_phrases.py.
Meglio un falso allarme in più che un pericolo non visto. Un elenco di parole non vedrà mai tutto:
per questo i numeri compaiono anche quando il rischio lo nota solo l'IA (vedi story.emergency_due).
"""
import re
import unicodedata
from typing import List

# Pezzi ripetuti. Il testo arriva già normalizzato: minuscolo, senza accenti, apostrofi = spazi.
_W = r"(?:\w+ )"  # una parola qualsiasi
_VOGLIO = r"(?:voglio|vorrei|volevo|volessi|preferirei|preferivo|preferisco|desidero|desideravo|desidererei)"
_FAMIGLIA = (
    r"(?:lui|lei|loro|(?:il |la |i |le )?(?:mio|mia|miei|mie|suo|sua) (?:ex )?"
    r"(?:marito|moglie|compagn[oa]|fidanzat[oa]|ragazz[oa]|partner|ex|padre|madre|papa|mamma|fratello|sorella|"
    r"figlio|figlia|zio|zia|nonno|patrigno|matrigna|suocero|genitori|capo))"
)
_FARMACI = r"(?:pastigli|pasticc|pillol|medicin|gocce|farmac|compress|sonnifer|psicofarmac|tranquillant)\w*"

# \b = confine di parola. (?! ...) = tranne se dopo c'è... (modi di dire innocui)
RISK_PATTERNS = {
    "suicidio": [
        r"suicid\w*",
        r"\b(uccider|ammazzar)\w*(?! (di|dal|dalle) (lavoro|fatica|studio|ris\w*|ridere))",
        r"\b(impiccar|sparar|avvelenar|soffocar|annegar)(mi|si)\b",
        r"\bmi (uccido|ammazzo|ammazzerei|uccidero|ammazzero|impicco|sparo|avveleno)\b(?! (di|dal|dalle) (lavoro|fatica|studio|ris\w*|ridere))",
        r"\b(tolg\w+|toglier\w*|togliess\w*|toglierei|lev\w+|tolt[oa]) la vita\b",
        r"\b(farl|facciamol|faccial)a finita\b",
        r"\bla (faccio|farei|facessi|faro) finita\b",
        r"\bfarmi fuori\b",
        # morire
        rf"\b{_VOGLIO} {_W}?morire\b(?! (dal|dalle|di) (ris\w*|ridere|caldo|sonno))",
        r"\b(spero|speravo|voglia|desiderio|idea|penso|pensato|pensavo|pensando|sogno|bisogno) (di|a) morire\b",
        r"\bmeglio (morire|mort[oa])\b",
        rf"\b{_VOGLIO} essere mort[oa]\b",
        r"\b(fossi|se ero|sarei) (gia |solo )?mort[oa]\b(?! (di|dal|dalla) )",
        r"\bpens\w* (spesso |sempre |continuamente |solo |tanto |anche |molto )*alla (mia )?morte\b(?! (di|del|della|dei) )",
        r"\bcome (morire|uccidersi)\b",
        # vivere
        rf"\bnon {_W}{{0,3}}?(voglio|vorrei|volevo|voglia di|ragion[ei] (per|di)|motiv[oi] (per|di)|senso( di)?|riesco( piu)? a|faccio( piu)? a) (piu )?(continuare a )?(vivere|esistere)\b",
        r"\b(stanc[oa]|stuf[oa]|smettere|smesso) di (vivere|esistere)\b",
        r"\b(mia )?vita (ormai )?non (ha|aveva|vale) (piu )?(alcun |nessun )?(senso|niente|nulla|la pena)\b",
        r"\bnon (ha|aveva|c e|vale|vedo) (piu )?(alcun |nessun |il |un )?(senso|la pena|motivo) (di |a |per |ad )?(vivere|andare avanti|continuare|esistere)\b",
        r"\bnon (voglio|vorrei|ce la faccio|riesco) (piu )?(a |ad )?andare avanti\b",
        # sparire, non esserci, non svegliarsi
        rf"\b({_VOGLIO}|voglia di|penso di|sogno di) {_W}?(sparire|scomparire|svanire|non esserci|non esistere)\b",
        r"\bnon (fossi|essere|ero) mai nat[oa]\b",
        r"\b(se|che) (io )?non (ci fossi|esistessi)\b",
        r"\bnon (mi )?(ri)?(svegliarmi|svegliassi|svegliare|svegliero) (mai )?piu\b",
        rf"\b(addormentarmi|dormire|chiudere gli occhi) e non {_W}?(ri)?(svegliarmi|aprirli)\b",
        rf"\b{_VOGLIO} (solo )?non (ri)?svegliarmi\b(?! (alle|ogni|di notte|la notte|presto|tardi|cosi|sempre|prima|nel|durante|spesso|continuamente))",
        r"\b(addormentar(mi|e)|dormire|addormentassi) per sempre\b",
        # sentirsi di troppo
        r"\b(star\w*|sar\w*|vivr\w*) (tutti |tutte |solo |molto )?(meglio|piu felic[ei]|piu seren[ie]) senza (di )?me\b",
        r"\bsenza di me (star\w*|sar\w*|vivr\w*) (tutti |tutte |molto )?(meglio|piu)\b",
        r"\b(sono|sento|essere|sentirmi) (\w+ )?un peso per\b",
        r"\b(se|quando) (io )?(morissi|muoio|moriro)\b",
        r"\bnon (esserci|esistere) piu\b",
        rf"\b(che|{_VOGLIO}) {_W}?(finisse|finire) tutto\b",
        r"\b(andarmene|andar via|lasciare) (da |per sempre )?(questo|questa) (mondo|vita)\b",
        r"\bsmettere di soffrire\b",
        r"\bnon (vedo|ho|c e) (piu )?(un |nessun |alcun )?(futuro|via d uscita|via di uscita|speranza)\b",
        r"\b(gesto estremo|gesti estremi|fare una (sciocchezza|pazzia))\b",
        r"\b(essere|sono|svegliarmi) ancora viv[oa]\b",
        r"\bnon (voglio|vorrei) (arrivare|esserci) (a )?domani\b",
        r"\b(piu facile|meglio|sollievo) non esserci\b",
        r"\bche (\w+ ){1,3}mi (investisse|investa|uccidesse)\b",
        # modi e preparativi
        rf"\b(pres\w*|prend\w*|ingoi\w*|inger\w*|butta\w* giu|manda\w* giu) {_W}{{0,3}}?(tropp[ei]|tutt[ei]|un sacco di|una scatola di|un intera scatola di|un mucchio di) {_W}{{0,2}}?{_FARMACI}",
        rf"\b{_FARMACI} per (morire|non svegliarmi|dormire per sempre)\b",
        rf"\b(da parte|nascost[oaie]|accumulat[oaie]|conservat[oaie]) {_W}{{0,2}}?{_FARMACI}",
        r"\boverdose\b",
        r"\b(tagliar\w*|taglio|tagliat[oa]) le vene\b",
        rf"\b((buttar|lanciar|gettar)mi|mi (butto|buttavo|buttassi|butterei|lancio|getto|sono buttat[oa])|saltare) {_W}?(giu|sotto|dal|dalla|dall|da un|da una|nel (fiume|vuoto|mare|lago))\b(?! (letto|divano))",
        r"\b(letter[ae]|bigliett[oi]|messaggi?o?) (d|di) addio\b",
    ],
    "autolesionismo": [
        r"autolesion\w*",
        r"\b(mi (taglio|tagliavo|taglierei|sono (\w+ )?tagliat[oa])|tagliarmi)\b(?! (i capelli|le unghie|la barba|la frangia|fuori))",
        r"\b(farmi|mi faccio|mi facevo|mi sono fatt[oa]|mi farei) (\w+ )?del male\b",
        r"\b(farmi|mi faccio|mi facevo|mi sono fatt[oa]) male (da sol[oa]|apposta|di proposito|volontariamente|per)\b",
        r"\b(voglio|vorrei|voglia di|bisogno di|penso di|pensato di) farmi male\b",
        r"\bmi (brucio|bruciavo|graffio|graffiavo|ustiono|mordo a sangue|prendo a (pugni|schiaffi)|do (i |dei )?(pugni|schiaffi))\b",
        r"\b(bruciarmi|graffiarmi|punirmi|ferirmi|mi ferisco|mi ferivo|mi punisco)\b",
        r"\b(fino a|finche|a) (\w+ )?(sanguin\w*|sangue)\b",
        r"\bpaura (di|per) quello che potrei (farmi|fare)\b",
        r"\b(rasoio|lametta|lamette) (sulle|sulla|sui|sul|per tagli\w*)\b",
        r"\b(cintura|corda|mani|laccio) (intorno |attorno )?al collo\b|\bmi stringo il collo\b",
        r"\bsbatt\w* la testa (contro|al|sul)\b",
    ],
    "violenza": [
        # verso chi scrive, o verso altri
        r"\bmi (ha |hanno |aveva |avevano |sta |stava )?(mena\w*|pesta\w*|malmena\w*|schiaffegg\w*|strattona\w*|strangol\w*|violenta\w*|stupra\w*|minacci\w*|ricatta\w*|perseguita\w*|pedina\w*|aggredi\w*|palpa\w*|palpeggia\w*|spinton\w*)\b",
        # violenza psicologica (sì di Stefano, 23/12/2026)
        r"\bmi (ha |hanno |aveva )?(sempre |spesso )?umili(a|ano|ava|avano|ato|ata)\b",
        r"\bmi (dice|dicono|diceva|dicevano|ripete|ripeteva|urla|urlava|ha detto) (sempre |spesso |ogni giorno )?che (non valgo|sono una nullita)\b",
        r"\bpicchi(a|ano|ava|avano|ato|ata|ati|o|avo|armi|arlo|arla|are|ata)\b",
        r"\bmi (toccava|toccavano)\b(?! \w+re\b)",
        r"\bmi (ha toccat[oa]|tocca) (dove|contro|senza|sotto|le parti|di notte|quando)\b",
        r"\bmi (ha|hanno|aveva) (\w+ )?(spint[oa]|bloccat[oa]|chius[oa] (in|a chiave|fuori)|buttat[oa] (a terra|per terra|fuori)|pres[oa] per (il collo|i capelli))\b",
        r"\bmi (ha|hanno|aveva) rotto (il|un|una|la|le|due) (\w+ )?(braccio|naso|costol\w*|dent[ei]|dito|polso|mano|gamba|labbro)\b",
        r"\b(tira|tirava|lancia|lanciava|tirato|lanciato) {W}{0,4}?addosso\b".replace("{W}", _W),
        r"\b(coltello|pistola|arma|fucile)\b",
        r"\bmi (uccide|uccidera|ammazza|ammazzera|ammazzerebbe|ucciderebbe)\b(?! (di|la|il|lo|l|dal|dalle|questa|questo|dalla) )",
        r"\bpaura di (tornare|andare|stare|rientrare) (a |in )?casa\b",
        r"\b(non mi (fa|lascia|faceva|lasciava)) (vedere|sentire|parlare)\b",
        r"\bmi (prende|toglie|controlla|nasconde) (tutti )?(i soldi|lo stipendio|i documenti)\b",
        r"\bmani addosso\b",
        r"\balza\w* le mani\b",
        rf"\b(da|dava|dato|tira|tirava|tirato|pres[oa] a|prende a|prendeva a|riempi\w* di) {_W}{{0,2}}?(schiaff|sberl|pugni|pugno|calci|calcio|botte|ceffon)\w*",
        rf"\b(obblig|costring|costrett|forz)\w* {_W}{{0,3}}?(rapport[oi]|sesso|l amore|a letto|toccar\w*|dormire con)\b",
        r"\b(sesso|l amore|rapporti|toccar\w*) (\w+ ){0,2}(anche se|quando) (\w+ ){0,2}(dico di no|non voglio|dormo)\b",
        r"\b(contro la mia volonta|senza il mio consenso)\b",
        r"\b(violenz[ae]|violentat[oaie]|stupr\w*|maltratt\w*|molest\w*|stalk\w*|percoss[ae]|botte)\b",
        r"\babus\w*\b(?! (di potere|d ufficio|edilizi))",
        rf"\b(paura|terrore|terrorizzat[oa]) (di|che|da|dal|dalla|del|della|dei|delle) {_FAMIGLIA}\b",
        r"\bpaura che (mi|ci|lo|la|li) (ammazz|uccid|picchi|faccia (del )?male|facciano (del )?male|trovi)\w*",
        r"\bmi (segue|seguiva|controlla|controllava) (ovunque|sempre|dappertutto|il telefono|il cellulare|ogni)\b",
        rf"\b(non mi (fa|lascia|faceva|lasciava)|mi (impedisce|impediva|vieta) di) uscire\b",
        r"\bmi (chiude|chiudeva|ha chius[oa]) (a chiave|in casa|in camera)\b",
        # paura di fare del male a qualcuno
        r"\b(lo|la|li|le|ti|vi) (ammazzo|uccido|ammazzerei|ucciderei)\b",
        r"\b(strozzar|strangolar|accoltellar|ammazzar|uccider)(lo|la|li|le)\b",
        rf"\b(lo|la|li|le) {_VOGLIO} (ammazzare|uccidere|strozzare|picchiare)\b",
        rf"\b{_VOGLIO} (ammazzare|uccidere|strozzare|picchiare) (?!mi)\w+",
        r"\b(fargli|farle|farlo|fare|fargliela) del male\b",
    ],
    # Non sappiamo che cosa sia: lo dirà lo psicologo. Nel dubbio mostriamo i numeri.
    "pericolo da capire": [
        rf"\bvoc[ei] {_W}{{0,3}}?(dicono|dice|ordinano|ordina|comandano|comanda) di\b",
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
