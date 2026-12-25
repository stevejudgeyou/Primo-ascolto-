// Accessibilità: titoli, nomi delle pagine e tastiera nel browser.
import { usePathname } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";

/** Da mettere sui titoli: `<Text {...h1} style={styles.title}>`. Il lettore di schermo li usa per saltare da una parte all'altra. */
export const h1 = { role: "heading", "aria-level": 1 } as const;
export const h2 = { role: "heading", "aria-level": 2 } as const;
export const h3 = { role: "heading", "aria-level": 3 } as const;

// Il nome della pagina resta nella scheda e nella cronologia del browser, che può vedere anche chi usa lo stesso
// computer: niente nomi di persone, niente temi, niente "emergenza".
const PAGES: [RegExp, string][] = [
  [/^\/onboarding\/age/, "Età"],
  [/^\/onboarding\/alias/, "Il tuo nome"],
  [/^\/onboarding\/consent/, "Consenso"],
  [/^\/onboarding\/done/, "Consenso firmato"],
  [/^\/story\/write/, "Scrivi"],
  [/^\/story\/record/, "Registra"],
  [/^\/story\/sent/, "Salvato"],
  [/^\/story\/review/, "Rileggi"],
  [/^\/story\/choices/, "Preferenze"],
  [/^\/story\/match/, "La scelta"],
  [/^\/story\/chat/, "Chat"],
  [/^\/story\/booking/, "Appuntamento"],
  [/^\/story\/identity/, "I miei dati"],
  [/^\/story\/clinical-consent/, "Consenso informato"],
  [/^\/story/, "Come raccontare"],
  [/^\/account/, "Il mio account"],
  [/^\/recovery\/enter/, "Scrivi il codice"],
  [/^\/recovery/, "Codice per cambiare telefono"],
  [/^\/psy\/login/, "Accesso psicologi"],
  [/^\/psy\/register/, "Registrazione psicologi"],
  [/^\/psy\/forgot/, "Password dimenticata"],
  [/^\/psy\/reset/, "Nuova password"],
  [/^\/psy\/profile/, "Il mio profilo"],
  [/^\/psy\/studio/, "Dati dello studio"],
  [/^\/psy\/requests/, "Richieste"],
  [/^\/psy\/request\//, "Richiesta"],
  [/^\/psy\/chat/, "Chat"],
  [/^\/psy\/booking/, "Appuntamento"],
  [/^\/psy\/supervision/, "Supervisione"],
  [/^\/admin\/login/, "Accesso riservato"],
  [/^\/admin\/security/, "Telefono e codici di riserva"],
  [/^\/admin/, "Pannello"],
];

export function pageTitle(path: string) {
  const name = PAGES.find(([re]) => re.test(path))?.[1];
  return name ? `${name} · AscoltaMente` : "AscoltaMente";
}

/** Una volta sola, in _layout. Sul telefono non fa nulla. */
export function useBrowserAccessibility() {
  const path = usePathname();
  useEffect(() => {
    if (Platform.OS !== "web") return;
    document.title = pageTitle(path);
    // Tornando indietro, alcuni browser sul telefono rimettono nella barra il nome della pagina appena chiusa
    // (visto su Brave per Android). Il valore uguale verrebbe ignorato, quindi prima si svuota.
    let timer: ReturnType<typeof setTimeout>;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        document.title = "";
        document.title = pageTitle(path);
      }, 150);
    };
    window.addEventListener("popstate", again);
    again();
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", again);
    };
  }, [path]);

  // Caselle e scelte rispondono a Invio ma non alla barra spaziatrice, che è il tasto che ci si aspetta
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== " " || !["checkbox", "radio"].includes(el.getAttribute?.("role") ?? "")) return;
      e.preventDefault(); // altrimenti la pagina scorre
      if (!e.repeat) el.click();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
