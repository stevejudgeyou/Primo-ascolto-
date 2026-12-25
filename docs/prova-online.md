# Versione di prova online (gratis, server in UE, solo dati inventati)

Serve per far provare l'app dal browser (anche dal telefono) senza installare nulla.
**Non è il servizio vero:** in alto c'è sempre la striscia "Versione di prova: usa solo dati inventati".

## Come è fatta

| Pezzo | Servizio | Dove | Costo |
|---|---|---|---|
| Server + app web (un solo servizio) | Render, piano gratuito | Francoforte | 0 € |
| Database | MongoDB Atlas, piano gratuito M0 | Francoforte (AWS eu-central-1) | 0 € |

Con `DEMO_MODE=true` (vedi `backend/demo.py`):
- trascrizione, analisi IA, email e notifiche sono finte: il server **non parte** se una di queste è vera;
- ci sono i 9 psicologi finti (uno a Catania) per provare la scelta;
- i motori di ricerca non indicizzano il sito;
- l'accesso al pannello admin si crea da solo con l'email e la password che inserisci su Render.

Limiti del gratis: dopo 15 minuti senza visite il server si addormenta e la prima apertura
può richiedere circa un minuto. Il database tiene 512 MB, più che sufficienti per le prove.

## Passi (una volta sola, circa 20 minuti)

1. **Database (MongoDB Atlas)**
   - Crea un account gratuito su mongodb.com/cloud/atlas.
   - "Create cluster": scegli **M0 Free**, fornitore **AWS**, regione **Frankfurt (eu-central-1)**.
   - Crea un utente del database con una password (salvala).
   - In "Network Access" aggiungi `0.0.0.0/0` (Render gratuito non ha un indirizzo fisso).
   - "Connect" > "Drivers": copia l'indirizzo che inizia con `mongodb+srv://` e metti la password al posto di `<db_password>`.
2. **Server (Render)**
   - Crea un account gratuito su render.com (puoi entrare con GitHub).
   - "New" > "Blueprint", scegli il repository `Primo-ascolto-`: Render legge `render.yaml`.
   - Compila i tre campi richiesti: `MONGO_URL` (l'indirizzo di Atlas), `DEMO_ADMIN_EMAIL` (la tua email),
     `DEMO_ADMIN_PASSWORD` (almeno 12 caratteri). Le chiavi segrete le genera Render da solo.
   - Conferma. Dopo qualche minuto l'app è su un indirizzo tipo `https://primo-ascolto-prova.onrender.com`.
3. **Prova**: apri l'indirizzo. Come admin vai su `/admin/login`. Gli psicologi si registrano dall'app
   e tu li approvi dal pannello.

## Il secondo codice del pannello

Al primo accesso, dopo la password, il pannello chiede di collegare il telefono: serve un'app gratuita per i
codici, come Google Authenticator. Fallo subito dopo l'aggiornamento: finché non è collegato, basta la password.
Poi ti mostra 8 codici di riserva: scrivili su carta.

- **Telefono perso:** al momento del codice premi "Non ho il telefono" e usa un codice di riserva. Poi, in fondo al
  pannello, "Telefono e codici di riserva" > "Collega un telefono nuovo".
- **Persi anche i codici di riserva:** su Render apri il servizio, "Environment", aggiungi la variabile
  `DEMO_ADMIN_RESET_2FA` con un testo qualsiasi (per esempio la data di oggi) e salva. Quando il server è di nuovo
  "Live", entra con email e password e ricollega il telefono. La prossima volta scrivi un testo diverso.
- Chi può entrare nel tuo account Render può fare lo stesso: proteggi anche quello con la verifica in due passaggi.

**Se uno dei due servizi chiede una carta di credito o un piano a pagamento, fermati e avvisa:
deve restare tutto gratis.**

## Aggiornare

L'aggiornamento automatico è spento (`autoDeploy: false`): su Render premi "Manual Deploy" quando vuoi
la versione più recente di `main`.

## Regole

- Solo dati inventati: niente racconti, nomi o codici fiscali veri. Lo dice anche la striscia in alto.
- Non pubblicare il link: condividilo solo con chi deve provare.
- Per un pilota con persone vere servono prima: contratti sul trattamento dei dati (DPA) con i fornitori,
  la DPIA, il consenso rivisto e i servizi veri attivati (fase 2 del piano costi).
