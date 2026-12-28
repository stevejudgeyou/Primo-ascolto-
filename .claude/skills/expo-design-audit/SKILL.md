---
name: expo-design-audit
description: Measure how consistent the Expo app's visual system is (colors, spacing, type, shared components) and spot generic or web-like patterns. Use before adding a component or when screens start to look different from each other.
license: MIT
---

# Expo design audit

## Per AscoltaMente (vale più di tutto il resto)

- Colori, spazi e caratteri stanno in `frontend/src/theme.ts`; bottoni, barra in alto, piede con il 112 ed errori in `frontend/src/components/ui.tsx`. Prima di creare un pezzo nuovo si riusa o si estende quello che c'è.
- Scelte nostre, non errori: solo tema chiaro, caratteri Lora e DM Sans, barra in alto disegnata da noi, stelle e luci di Natale, comparsa graduale nella sola pagina iniziale, finestra a tutto schermo per le emergenze.
- I comandi trovano candidati, non errori: guardare sempre la schermata prima di segnalare.
- Non si installano la versione completa di Expo, i suoi automatismi o l'invio di commenti a Expo.

## How to work

1. Run the checks in [references/audit.md](references/audit.md) from `frontend/`.
2. Go through the 20 signs in [references/native-slop.md](references/native-slop.md) on real screenshots.
3. Report first; change code only when asked, one screen at a time.
