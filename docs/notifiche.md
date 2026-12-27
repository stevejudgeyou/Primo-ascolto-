# Notifiche sul telefono

## Cosa fanno

| Chi riceve | Quando | Testo (sempre lo stesso) |
|---|---|---|
| Psicologo | arriva una nuova richiesta | "Hai una nuova richiesta. Apri l'app per leggerla." |
| Psicologo | la persona scrive in chat | "Hai un nuovo messaggio. Apri l'app per leggerlo." |
| Psicologo | il messaggio fa scattare il controllo del pericolo | "Hai un messaggio segnato come urgente. Aprilo appena puoi." |
| Psicologo | la persona sceglie, sposta o disdice un incontro, o chiede altri orari | "Hai un aggiornamento su un incontro. Apri l'app per vederlo." |
| Psicologo | la persona con un incontro fissato cambia psicologo o cancella il suo account | "Un incontro è stato annullato e non è più in elenco. Apri l'app per vedere quelli rimasti." |
| Psicologo | la persona cambia psicologo o cancella l'account dopo aver firmato il consenso | "Hai un documento da scaricare e conservare. Apri l'app entro 30 giorni." |
| Psicologo | la persona sceglie un altro psicologo | "Una richiesta è stata chiusa e non è più in elenco. Apri l'app per vedere quelle rimaste." |
| Persona e psicologo | un incontro fissato è nelle prossime 24 ore (una volta, solo tra le 9 e le 21; non se è stato fissato o spostato da meno) | "Hai un appuntamento nelle prossime 24 ore. Apri l'app per i dettagli." |
| Persona | lo psicologo propone, sposta o disdice un incontro | "Hai un aggiornamento. Apri l'app per vederlo." |
| Persona | lo psicologo accetta o rifiuta la richiesta | "Hai un aggiornamento. Apri l'app per vederlo." |
| Persona | lo psicologo non risponde da 48 ore o non è più disponibile (solo tra le 9 e le 21) | "Hai un aggiornamento. Apri l'app per vederlo." |
| Persona | non apre l'app da 11 mesi: dopo 12 l'account si cancella (solo tra le 9 e le 21) | "Non apri l'app da molto tempo. Aprila se vuoi tenere il tuo account." |
| Persona | lo psicologo scrive in chat | "Hai un nuovo messaggio. Apri l'app per leggerlo." |

Regole di riservatezza:
- Mai il testo del racconto o dei messaggi, mai nomi. I testi sono fissi in `backend/push.py`.
- Per la persona non si nomina nemmeno lo psicologo: lo schermo bloccato può vederlo chiunque.
  Anche il rifiuto ha lo stesso testo neutro dell'accettazione.
- Su Android lo schermo bloccato mostra solo il nome dell'app, non il testo dell'avviso.
- Il permesso si chiede solo quando la persona tocca "Attiva gli avvisi", mai all'improvviso.
- Toccando l'avviso si apre la schermata giusta; l'avviso non contiene codici della persona o della richiesta.
- Il telefono si scollega all'uscita dall'account e quando l'account viene cancellato.
  Se sullo stesso telefono si entra con un altro account, il vecchio account non gli manda più avvisi.

Il servizio di Expo (azienda statunitense) riceve solo il codice del telefono e il testo generico:
va citato nell'informativa privacy tra i fornitori.

## Cosa serve per farle funzionare davvero

1. **Account Expo** (gratis): su expo.dev, poi nella cartella `frontend` `npx eas-cli init`.
   Questo aggiunge il codice del progetto in `app.json` (`extra.eas.projectId`). Senza, l'app non mostra l'invito.
2. **Android**: un progetto Firebase (gratis) e la sua chiave caricata su expo.dev (guida "FCM credentials").
3. **iPhone**: serve l'account Apple Developer, **99 $ l'anno**. È una spesa: chiedere a Stefano prima.
4. Nel server: `PUSH_PROVIDER=expo` (in prova resta `fake`, che salva gli avvisi nella collezione `fake_push`).
5. Le notifiche non funzionano in Expo Go né sul web: serve una "development build" (`eas build`, piano gratuito).
