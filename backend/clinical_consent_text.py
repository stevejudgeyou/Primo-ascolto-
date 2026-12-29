"""Modello del consenso informato e dell'informativa privacy dello psicologo.

L'app lo riempie da sola con i dati dello studio (dal profilo dello psicologo) e con quelli della persona
(condivisi con il primo messaggio). La persona deve solo leggere e firmare.

Il testo segue il modello che Stefano usa nel suo studio (contratto e consenso informato con informativa
art. 13 GDPR), adattato all'app. Va fatto rivedere una volta sola da un consulente prima del lancio.

Formato come consent_text.py: paragrafi separati da una riga vuota, il primo è il titolo,
un paragrafo con più righe mostra la prima riga come intestazione.
Se cambi il testo, aumenta CLINICAL_CONSENT_VERSION: i moduli già firmati restano com'erano.
"""
CLINICAL_CONSENT_VERSION = "1.1"  # 1.1: solo il nome dell'app, AscoltaMente al posto di Primo Ascolto

CODICE_URL = "https://www.psy.it/la-professione-psicologica/codice-deontologico-degli-psicologi-italiani/"
GARANTE = "Garante per la protezione dei dati personali, piazza Venezia 11, 00187 Roma, www.garanteprivacy.it"


def render(psy: dict, studio: dict, person: dict, date_it: str) -> str:
    """Restituisce il testo completo, già compilato. Nessun campo resta vuoto: i dati mancanti bloccano prima."""
    fee = f"{psy['fee_eur']} euro a incontro"
    if studio.get("fee_note"):
        fee += f" ({studio['fee_note']})"

    modes = psy.get("modes") or []
    where = []
    if "di persona" in modes:
        where.append(f"in presenza, presso lo studio in {studio['address']}")
    if "online" in modes:
        online = "online, in videochiamata"
        if studio.get("online_platform"):
            online += f" con {studio['online_platform']}"
        where.append(online)
    where_text = " oppure ".join(where) if where else "nelle modalità concordate"

    professional = "\n".join(
        [
            "Il professionista",
            f"{psy['name']}, {'psicologa iscritta' if psy.get('gender') == 'donna' else 'psicologo iscritto'} all'Albo dell'Ordine degli Psicologi della regione {psy['albo_region']} "
            f"con il numero {psy['albo_number']}.",
            f"Studio: {studio['address']}. Telefono: {studio['phone']}. Email: {psy['email']}"
            + (f". PEC: {studio['pec']}" if studio.get("pec") else "")
            + (f". Partita IVA: {studio['vat_number']}" if studio.get("vat_number") else "")
            + ".",
        ]
    )
    assisted = "\n".join(
        [
            "La persona assistita",
            f"{person['first_name']} {person['last_name']}, codice fiscale {person['tax_code']}, "
            f"residente in {person['street']}, {person['postal_code']} {person['city']} ({person['province']}). "
            f"Email: {person['email']}. Telefono: {person['phone']}.",
        ]
    )

    sections = [
        "Consenso informato e informativa sul trattamento dei dati",
        f"Modulo preparato il {date_it} per le prestazioni psicologiche concordate tramite l'app AscoltaMente.",
        professional,
        assisted,
        "Le prestazioni\n"
        f"Il professionista propone prestazioni di {studio['services']}. Gli incontri si svolgono {where_text}. "
        "Se servisse il coinvolgimento di altri professionisti, la persona ne sarà informata prima.",
        "Strumenti, durata e frequenza\n"
        f"Strumento principale: {studio['tools']}. Ogni incontro dura indicativamente {studio['session_minutes']} minuti, "
        f"con frequenza {studio['frequency']}. La durata complessiva non si può stabilire in anticipo: "
        "dipende dalle esigenze della persona e viene concordata insieme.",
        "Il compenso\n"
        f"Il compenso pattuito è di {fee}. Modalità di pagamento: {studio['payment_methods']}. "
        "La detrazione fiscale del 19% spetta solo se il pagamento è tracciabile (bonifico, carta, bancomat). "
        "Il compenso non dipende dall'esito o dai risultati dell'intervento. "
        "Se le prestazioni dovessero cambiare rispetto a quanto previsto, il professionista comunicherà prima il nuovo preventivo.",
        "Interrompere il percorso\n"
        "La persona può interrompere il percorso in qualsiasi momento, anche subito, comunicandolo al professionista. "
        "Il professionista può interromperlo, con un congruo preavviso, per necessità o grave impedimento; "
        "in quel caso indica, se possibile, un altro professionista.",
        "Segreto professionale e suoi limiti\n"
        "Il professionista è tenuto al segreto professionale e al rispetto del Codice deontologico degli psicologi italiani "
        f"({CODICE_URL}). Il segreto può essere superato solo nei casi previsti dalla legge (per esempio obbligo di referto "
        "o di denuncia) oppure quando c'è un pericolo grave per la vita o la salute della persona o di altri.",
        "Materiale e fatture\n"
        "Il materiale elaborato dal professionista resta di sua proprietà; la persona può chiederne la restituzione. "
        "Le fatture vengono trasmesse al Sistema Tessera Sanitaria per la dichiarazione precompilata, "
        "salvo opposizione della persona, che si indica qui sotto prima della firma.",
        "Assicurazione\n"
        f"Il professionista è coperto da polizza assicurativa professionale n. {studio['insurance_policy']} "
        f"stipulata con {studio['insurance_company']}.",
        "Il ruolo di AscoltaMente\n"
        "AscoltaMente ha messo in contatto la persona con il professionista e ospita la chat, ma non partecipa alle prestazioni. "
        "Il racconto e la sintesi ricevuti tramite l'app sono usati dal professionista solo per il percorso con la persona.",
        "Informativa sul trattamento dei dati (art. 13 GDPR)\n"
        f"Titolare del trattamento è il professionista, ai recapiti indicati sopra. Tratta i dati anagrafici, di contatto e di "
        "pagamento e i dati sulla salute della persona per: svolgere le prestazioni concordate; adempiere agli obblighi di legge "
        "amministrativi, contabili e fiscali; contattare la persona per gli appuntamenti; supervisioni o intervisioni cliniche, "
        "solo con dati resi anonimi e non riconoscibili.",
        "Base giuridica e conservazione\n"
        "Il trattamento si basa sul contratto di prestazione professionale e sul consenso esplicito della persona per i dati "
        "sulla salute. I dati anagrafici e di pagamento si conservano per 10 anni dalla fine del rapporto (obblighi fiscali). "
        "I dati sulla salute si conservano per il tempo necessario e comunque per almeno 5 anni (art. 17 del Codice deontologico). "
        "Poi vengono cancellati o resi anonimi in modo sicuro.",
        "Chi riceve i dati\n"
        "I dati non vengono diffusi. Possono riceverli solo: pubbliche amministrazioni e autorità, nei casi previsti dalla legge; "
        "il commercialista o altri consulenti del professionista; i fornitori tecnici dell'app AscoltaMente, per la sola gestione "
        "tecnica. Non c'è alcuna decisione presa in modo automatico dal professionista.",
        "I diritti della persona\n"
        "La persona può chiedere in ogni momento al professionista di vedere, correggere, cancellare o ricevere i suoi dati, "
        "di limitarne o di opporsi al trattamento (artt. 15-21 GDPR), e può revocare il consenso senza effetto sul passato. "
        "Alcuni dati possono restare solo se lo impone la legge o per difendere un diritto. "
        f"Può fare reclamo al {GARANTE}.",
        "Dichiarazione\n"
        "Firmando dichiaro di aver letto e compreso questo documento, di aver potuto fare domande al professionista, "
        "di voler ricevere le prestazioni descritte e di acconsentire al trattamento dei miei dati, compresi quelli sulla salute, "
        "per le finalità indicate. Il conferimento dei dati è necessario: senza, le prestazioni non si possono svolgere.",
    ]
    return "\n\n".join(sections)
