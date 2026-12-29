# AscoltaMente

App in italiano che aiuta una persona a trovare lo psicologo più adatto. Non fa terapia né diagnosi:
la persona racconta (a voce o per iscritto), l'IA riassume con citazioni verificabili e il sistema
propone lo psicologo. Specifica di prodotto e PRD: vedi `docs/`.

## Com'è fatta

- `frontend/`: l'app (Expo + React Native, funziona su telefono e nel browser)
- `backend/`: il server (FastAPI + MongoDB)
- `docs/`: linee guida di design e report dei test fatti su Emergent

## Stato

| Step | Cosa | Stato |
|---|---|---|
| 1 | Benvenuto, maggiore età, nome, consenso firmato | fatto |
| 2 | Racconto a voce (audio cifrato) o per iscritto, con spunti | fatto |
| 3 | Trascrizione in parti brevi con il minuto (Mistral Voxtral, UE) | fatto (da provare con chiave vera) |
| - | Controllo del pericolo sul testo originale + schermata di emergenza (parole chiave da far rivedere a uno psicologo) | fatto |
| 4 | Rileggi: correggere parole, togliere parti, confermare | fatto |
| 5 | Analisi IA (Mistral Large 3) con verifica delle citazioni | fatto (da provare con chiave vera) |
| 6 | Conferma di temi e preferenze (modalità, città, budget, psicologa/psicologo) | fatto |
| 7 | Scelta dello psicologo: punteggio del PRD, "Scelta dell'AI" + altre 2 (psicologi di prova) | fatto |
| 8 | Area psicologi: registrazione, accesso, profilo in verifica fino al controllo dell'Albo (`backend/admin_psy.py`) | fatto |
| 9 | Invio del racconto allo psicologo: richieste con priorità, lettura del racconto riletto e della sintesi, accetta/rifiuta, 48 ore, nuova scelta | fatto |
| 10 | Chat persona-psicologo: "I miei dati" cifrati e condivisi con il primo messaggio, controllo del pericolo sui messaggi | fatto |
| 11 | Pannello admin: accesso creato solo da comando, approva/revoca psicologi, numeri e avvisi senza contenuti | fatto |
| 11b | Secondo codice per il pannello, obbligatorio: app dei codici sul telefono (TOTP), 8 codici di riserva, cambio telefono, blocco dopo 5 errori; se si perde tutto `admin_psy.py azzera-codice EMAIL` (`backend/admin_2fa.py`) | fatto |
| 12 | Conservazione e cancellazione: audio cancellato alla conferma del testo, racconto cancellato se nessuno accetta entro 30 giorni, l'account resta fino a 12 mesi senza utilizzo (avviso in app), "Cancella il mio account" per persona e psicologo, controllo ogni notte alle 3 (`backend/retention.py`) | fatto |
| 13a | Supervisione tra colleghi verificati: "Offro supervisione", elenco per tema, richiesta senza dati del paziente (codici fiscali, email e telefoni bloccati), 48 ore, chat cifrata; quota di 20 € solo indicata finché non ci sono i pagamenti (`backend/supervision.py`) | fatto |
| 13b | Supervisione di gruppo (2-8 posti, iscrizione, chat di gruppo; quota 6 € a partecipante solo indicata) e sponsorizzazione attivata dall'admin (19 €/mese solo indicati; etichetta "Sponsorizzato" in cima all'elenco supervisori, mai nello smistamento delle persone) | fatto |
| Extra | "Password dimenticata" per gli psicologi: link via email (Brevo in produzione, finto in sviluppo), valido un'ora e una sola volta; chiude gli accessi aperti sugli altri dispositivi (`backend/mailer.py`) | fatto |
| Extra | Albero stilizzato in alto (benvenuto e testate); dal 1° dicembre all'8 gennaio palline, stella e fili di lucine che si accendono piano, ferme con "riduci movimento" (`frontend/src/components/tree.tsx`, `christmas.tsx`). Tolta la foto esterna dal benvenuto | fatto |
| Extra | Prenotare il primo incontro (`backend/booking.py`): lo psicologo che ha accettato propone fino a 6 orari con prezzo e durata, la persona ne sceglie uno, tutti e due possono spostare o disdire; la persona può cambiare psicologo in ogni momento, anche dopo un incontro; giorno, ora e luogo cifrati, niente pagamenti in app. Promemoria: nella home il giorno prima e il giorno stesso, "Aggiungi al calendario" senza nomi né dettagli, avviso generico sul telefono quando le notifiche saranno attive (`backend/reminders.py`) | fatto |
| Extra | Orari nell'abbinamento (`backend/hours.py`): la persona indica quando può e lo psicologo quando ha posto (facoltativo per tutti e due); una regola, non l'IA, mette prima chi ha almeno un'ora in comune; se nessuno combacia lo dice e mostra l'orario più vicino. Ordine: città, orari, preferenza psicologa/psicologo, punteggio; con "violenza subita" la preferenza viene prima di tutto. Gli orari della persona sono cifrati e li vede lo psicologo scelto | fatto |
| Extra | Consenso firmato allo psicologo (`backend/handover.py`): se la persona cambia psicologo o cancella l'account, il consenso firmato resta 30 giorni da scaricare; poi si cancella. A conservarlo per 5 anni è lo psicologo. Racconto e chat si cancellano subito | fatto |

## Provarla sul computer

Servono [Docker](https://www.docker.com/), Python 3.12+ e Node.js 22+.

```bash
# 1. Database
docker compose up -d

# 2. Server
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env        # poi riempi JWT_SECRET, AUDIO_ENC_KEY e DATA_ENC_KEY (istruzioni nel file): senza, il server non parte
.venv/bin/uvicorn server:app --port 8001 --reload

# 3. Test del server (in un altro terminale, con il server acceso)
cd backend && .venv/bin/pytest

# 4. App
cd frontend
cp .env.example .env
npm install
npx expo start              # premi "w" per il browser, oppure inquadra il QR con Expo Go
```

## Regole fisse

- L'IA non fa diagnosi né ipotesi cliniche: riporta solo ciò che la persona ha detto, con la fonte.
- Numeri di emergenza sempre visibili. Rischio rilevato = schermata di emergenza.
- Audio cifrato, usato solo per la trascrizione e cancellato quando la persona conferma il testo. Lo psicologo legge la trascrizione riletta.
- I file `.env` contengono segreti: non vanno mai su GitHub.
