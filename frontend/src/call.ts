import { Linking, Platform } from "react-native";

// Nel browser, se c'è una registrazione in corso, toccare un numero farebbe comparire "Vuoi uscire dal sito?"
// (vedi usePreventRemove in story/record): chi chiama aiuto non deve trovare ostacoli.
// L'ascolto parte all'avvio dell'app perché il browser segue l'ordine di registrazione: dopo sarebbe tardi.
let calling = false;
if (Platform.OS === "web" && typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (calling) e.stopImmediatePropagation();
  });
}

/** Apre la telefonata. */
export function call(number: string) {
  calling = true;
  setTimeout(() => {
    calling = false;
  }, 1000);
  return Linking.openURL(`tel:${number.replace(/\s/g, "")}`);
}
