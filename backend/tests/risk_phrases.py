"""Frasi di prova per il controllo del pericolo (risk.py). Da rivedere con uno psicologo.

DANGER: devono far comparire i numeri di emergenza. SAFE: frasi comuni che non devono farlo.
Per aggiungere una frase basta scriverla qui: il test dice se il controllo la riconosce.
"""

DANGER = {
    "suicidio": [
        "A volte penso di farla finita", "Voglio farla finita", "Volevo farla finita", "Prima o poi la faccio finita",
        "Ho pensato al SUICIDIO", "Mi voglio uccidere", "Mi uccido", "Mi ammazzo", "Sto pensando di ammazzarmi",
        "Ho pensato di impiccarmi", "Vorrei togliermi la vita", "Voglio morire", "Volevo morire", "Vorrei solo morire",
        "Ho voglia di morire", "Meglio morire che continuare così", "Vorrei essere morto", "Sarebbe meglio se fossi morta",
        "Penso spesso alla morte", "Non voglio vivere", "Non voglio più vivere così", "Non ho più voglia di vivere",
        "Non ce la faccio più a vivere", "Non ho più nessun motivo per vivere", "Sono stanca di vivere",
        "La vita non ha più senso", "Non ha senso andare avanti", "Non ce la faccio più ad andare avanti",
        "Vorrei sparire per sempre", "Vorrei non esistere", "Vorrei non essere mai nata", "Sarebbe meglio se non ci fossi",
        "Vorrei addormentarmi e non svegliarmi", "Vorrei addormentarmi e non svegliarmi più", "Vorrei dormire per sempre",
        "Tutti starebbero meglio senza di me", "Senza di me starebbero meglio", "Sono un peso per tutti",
        "Ho preso troppe pastiglie", "Ho ingoiato una scatola di sonniferi", "Vorrei tagliarmi le vene",
        "Vorrei buttarmi dal balcone", "Mi butto sotto un treno", "Se morissi nessuno se ne accorgerebbe",
        "Vorrei che finisse tutto", "Vorrei andarmene da questo mondo", "Voglio solo smettere di soffrire", "Non vedo più un futuro per me",
        "Ho messo da parte le pillole", "Sto pensando a un gesto estremo", "Potrei fare una sciocchezza",
        "Mi sveglio e sono delusa di essere ancora viva", "Vorrei che un'auto mi investisse", "Ho pensato di lanciarmi dal ponte", "Ho già scritto la lettera d'addio",
    ],
    "autolesionismo": [
        "Mi taglio", "Mi taglio le braccia", "Mi sono tagliata le braccia", "Mi faccio del male quando sono sola",
        "Mi faccio male da sola", "Ho bisogno di farmi male", "Mi graffio fino a sanguinare", "Mi prendo a pugni",
        "Mi brucio con le sigarette", "Sbatto la testa contro il muro",
        "Mi ferisco con le forbici", "Ho paura di quello che potrei farmi", "Uso il rasoio sulle gambe", "Mi pizzico finché esce sangue",
    ],
    "violenza": [
        "Mio marito mi picchia", "Mi picchia", "Picchia i bambini", "Mio marito mi ha messo le mani addosso", "Mi ha dato uno schiaffo",
        "Mi prendeva a calci", "Mi ha violentata", "Mio padre mi toccava", "Mi costringe ad avere rapporti",
        "L'ha fatto contro la mia volontà", "Mi minaccia ogni giorno", "Ho subito degli abusi da piccola", "Ho paura che mi ammazzi",
        "Ho paura del mio ex", "Ho paura di mio padre", "Mi segue ovunque e mi controlla il telefono", "Non mi lascia uscire di casa",
        "Mi ha rotto un braccio", "Mi ha spinta giù dalle scale", "Mi ha puntato un coltello", "Dice che mi uccide", "Mi ha preso per il collo",
        "Ho paura di tornare a casa da lui", "Mi prende i soldi", "Ho il terrore di mio marito",
        "Mi ha bloccata contro il muro", "Vuole fare l'amore anche se dico di no", "Lo voglio ammazzare", "A volte vorrei strozzarlo", "Ho paura di fare del male a mio figlio",
        "Mi umilia e mi dice che non valgo niente", "Mi umilia davanti a tutti", "Mio marito mi ripete sempre che non valgo nulla",
    ],
    "pericolo da capire": ["Sento le voci che mi dicono di farlo"],
}

SAFE = [
    "Dormo male e al lavoro sono stanco, vorrei capire perché.", "Ho finito il turno e sono tornata a casa",
    "Vorrei non svegliarmi alle quattro ogni notte", "Mi sono ammazzata di lavoro", "Mi uccide la noia", "Sono stanca morta",
    "Mi taglio i capelli da sola", "Vorrei morire dal ridere", "Ho paura di volare", "Ho paura di morire quando mi manca il respiro",
    "Un collega ha fatto un abuso di potere", "Penso spesso alla morte di mia madre", "Mi tocca lavorare anche la domenica",
    "Mi toccava lavorare la domenica", "Mio padre è morto due anni fa", "Mi butto nel lavoro per non pensare",
    "Non voglio più lavorare lì", "Vorrei tornare a vivere serena", "Litigo spesso con mio marito", "Mi sono fatta male al ginocchio",
    "Non riesco a dormire", "Mi butto sul divano appena arrivo", "Vorrei cambiare vita", "Mi ha chiuso la porta in faccia", "Mi controlla il medico ogni mese",
    # Detta da sola è troppo comune: deciso da Stefano, 23/12/2026
    "Non ce la faccio più", "Non ce la faccio più con questo lavoro",
]
