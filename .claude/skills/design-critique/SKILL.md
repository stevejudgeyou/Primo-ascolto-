---
name: design-critique
description: Critique the app's screens and flows from rendered screenshots (hierarchy, cognitive load, errors, accessibility). Use for "rivedi la grafica", a design review, or before calling a new screen finished.
license: Apache-2.0
---

# Design critique

## Per AscoltaMente (vale più di tutto il resto)

- Si giudicano le schermate vere, non solo il codice: telefono 390x844, telefono piccolo 360x640 e computer 1366x820, con dati finti in ogni stato (vuoto, in attesa, rifiutato, errore, senza rete).
- Prima di tutto la persona fragile: il 112 si vede sempre, da ogni schermata si torna indietro, un errore dice in italiano che cosa è successo e che cosa fare, niente fretta e niente colpa.
- Le azioni principali si vedono senza scorrere, anche sul telefono piccolo.
- Non rimettere in discussione le scelte approvate da Stefano: albero e testa, verdi salvia, Lora e DM Sans, disposizione su telefono e computer, etichetta piccola sopra i titoli nell'area psicologi, decorazioni di Natale.
- I personaggi "utente esperto" e i punteggi servono poco qui: usare soprattutto Jordan (prima volta), Sam (accessibilità) e Casey (telefono, interrotta).
- Il risultato è un elenco in parole semplici, dal più grave, con ciò che funziona. Il codice si cambia solo se Stefano lo chiede.
- Testo ridotto e adattato da impeccable: tolti il programma da avviare, gli agenti, il salvataggio dei rapporti e i comandi. Non scaricarli e non avviarli.

## How to work

1. Open every screen in its real states and look at the render.
2. Walk the flow as two or three personas from [references/critique-rubric.md](references/critique-rubric.md), counting the failed items of the cognitive load checklist.
3. Check the code against [references/audit-native.md](references/audit-native.md).
4. Reproduce each problem before reporting it. Order by severity: P0 blocks the task, P1 before real users, P2 next pass, P3 polish. Keep P3 few.
