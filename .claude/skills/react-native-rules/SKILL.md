---
name: react-native-rules
description: Rules that prevent crashes, stale state and slow screens in React Native and Expo. Use when writing or reviewing components in frontend/.
license: MIT
---

# React Native rules

## Per AscoltaMente (vale più di tutto il resto)

- L'app gira su telefono e nel browser: ogni modifica si prova in tutti e due. `accessibilityState` non arriva al browser, servono `aria-checked`, `aria-selected`, `aria-disabled`.
- Ogni `Pressable` ha `accessibilityRole` e un nome; altezza almeno 44.
- Ogni schermata che legge dati ha quattro stati: caricamento, errore con "Riprova" e 112, vuoto, contenuto. Mai mostrare il messaggio tecnico del browser.
- Si usano `react-native` e gli strumenti già installati: queste regole non sono un motivo per aggiungere librerie.
- Tolte dall'originale le regole che qui non servono (più progetti insieme, gallerie, menu, elenchi molto lunghi) e quelle in contrasto con il nostro stile.

## Rules

- [Never Use && with Potentially Falsy Values](rules/rendering-no-falsy-and.md)
- [Wrap Strings in Text Components](rules/rendering-text-in-text-component.md)
- [Use Pressable Instead of Touchable Components](rules/ui-pressable.md)
- [Use Native Modals Over JS-Based Bottom Sheets](rules/ui-native-modals.md)
- [Measuring View Dimensions](rules/ui-measure-views.md)
- [Use expo-image for Optimized Images](rules/ui-expo-image.md)
- [State Must Represent Ground Truth](rules/state-ground-truth.md)
- [Minimize State Variables and Derive Values](rules/react-state-minimize.md)
- [Use fallback state instead of initialState](rules/react-state-fallback.md)
- [useState Dispatch updaters for State That Depends on Current Value](rules/react-state-dispatcher.md)
- [Animate Transform and Opacity Instead of Layout Properties](rules/animation-gpu-properties.md)
