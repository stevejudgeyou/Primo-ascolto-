// Moduli: il bottone resta sempre attivo. Se manca qualcosa lo diciamo accanto al campo e ci portiamo la persona,
// invece di lasciare un bottone grigio senza spiegazioni.
import { ComponentRef, ReactNode, useRef, useState } from "react";
import { AccessibilityInfo, NativeScrollEvent, NativeSyntheticEvent, Platform, View } from "react-native";

import { ErrorText } from "@/src/components/ui";
import { spacing } from "@/src/theme";

/** Che cosa manca, nell'ordine in cui si vede nella pagina: [campo, frase da mostrare]. */
export type Problems = [key: string, message: string][];
type ViewRef = ComponentRef<typeof View>;
type Scroller = { scrollTo: (o: { y: number; animated?: boolean }) => void };

export function useMissing(problems: Problems) {
  const [shown, setShown] = useState(false);
  const spots = useRef<Record<string, ViewRef | null>>({});
  const scroller = useRef<Scroller | null>(null);
  const offset = useRef(0);

  function goTo(key: string, message: string) {
    const spot = spots.current[key];
    if (!spot) return;
    if (Platform.OS === "web") {
      const el = spot as unknown as HTMLElement;
      el.scrollIntoView({ block: el.offsetHeight > window.innerHeight / 2 ? "start" : "center" });
      el.querySelector<HTMLElement>("input, textarea, [role=radio], [role=checkbox]")?.focus({ preventScroll: true });
    } else {
      spot.measureInWindow((_x, y) => scroller.current?.scrollTo({ y: Math.max(0, offset.current + y - 160), animated: true }));
      AccessibilityInfo.announceForAccessibility(message);
    }
  }

  return {
    /** true se non manca niente; altrimenti mostra le frasi e porta al primo campo da completare. */
    check() {
      if (!problems.length) return true;
      setShown(true);
      goTo(...problems[0]);
      return false;
    },
    messageFor: (key: string) => (shown ? (problems.find(([k]) => k === key)?.[1] ?? "") : ""),
    register: (key: string) => (v: ViewRef | null) => {
      spots.current[key] = v;
    },
    /** Da mettere sulla pagina che scorre. */
    scroll: {
      ref: (v: unknown) => {
        scroller.current = v as Scroller | null;
      },
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = e.nativeEvent.contentOffset.y;
      },
      scrollEventThrottle: 32,
    },
  };
}

export type Missing = ReturnType<typeof useMissing>;

/** Il posto di un campo: sotto compare che cosa manca (`above`: sopra, per gli elenchi lunghi). */
export function Spot({ missing, id, above, children }: { missing: Missing; id: string; above?: boolean; children: ReactNode }) {
  const message = <ErrorText testID={`missing-${id}`} message={missing.messageFor(id)} />;
  return (
    <View ref={missing.register(id)} style={{ gap: spacing.xs }}>
      {above ? message : null}
      {children}
      {above ? null : message}
    </View>
  );
}
