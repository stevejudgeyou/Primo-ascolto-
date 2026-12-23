---
name: web-design-guidelines
description: Review UI code for Web Interface Guidelines compliance. Use when asked to "review my UI", "check accessibility", "audit design", "review UX", or "check my site against best practices".
metadata:
  author: vercel
  version: "1.1.0"
  argument-hint: <file-or-pattern>
---

## Per AscoltaMente (vale più di tutto il resto di questo file)

- L'app è React Native (Expo) e gira anche nel browser: traduci le regole web nei componenti usati qui. Attenzione: `accessibilityState` non arriva al browser con react-native-web, servono `aria-checked`, `aria-selected`, `aria-disabled`.
- Non applicare le regole inglesi: maiuscole nei titoli, "&" al posto di "e", virgolette curve. Restano i testi italiani e le scelte grafiche approvate da Stefano (albero, testa, colori, caratteri).
- Una verifica produce un elenco in parole semplici, dal più grave, con `file:riga` alla fine. Modifica il codice solo se te lo chiede.
- Le regole contano meno della prova: apri le schermate e controlla davvero prima di segnalare.

# Web Interface Guidelines

Review files for compliance with Web Interface Guidelines.

## How It Works

1. Read the bundled guidelines at [references/command.md](references/command.md)
2. Read the specified files (or prompt user for files/pattern)
3. Check against all rules in the guidelines
4. Output findings in the terse `file:line` format

## Guidelines Source

The rules are bundled with this skill in the [references/command.md](references/command.md) file. Read that file before each review. Do not fetch rules from the network.

The snapshot is pinned to a specific upstream commit:

Source: https://github.com/vercel-labs/web-interface-guidelines/blob/434b7f91364665f2f733b310ec54809bf8f37937/command.md

SHA-256: `d246b026f4f29b5823a9cc857f9edf3d2507002e055e32040cadeaf3b38e0234`

The file contains all the rules and output format instructions.
Where it says `$ARGUMENTS`, use the files or pattern the user asked to review.

## Aggiornare le regole

Mai in automatico: una versione nuova va riletta per intero e passa da una PR approvata da Stefano.

## Usage

When a user provides a file or pattern argument:
1. Read [references/command.md](references/command.md)
2. Read the specified files
3. Apply all rules from the guidelines
4. Output findings using the format specified in the guidelines

If no files specified, ask the user which files to review.
