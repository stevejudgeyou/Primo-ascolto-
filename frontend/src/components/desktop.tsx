// Su computer (dai 900 px in su) le pagine non si allargano più quanto lo schermo:
// - percorso della persona: due colonne, il contenuto a sinistra e un solo albero nel riquadro verde a destra,
//   che resta fermo e cresce da una schermata all'altra;
// - area psicologi e amministrazione: una colonna centrata, con il menu in alto per chi è entrato.
import { router, useFocusEffect, usePathname } from "expo-router";
import { ReactNode, useCallback, useSyncExternalStore } from "react";
import { Pressable, ScrollView, StyleProp, Text, useWindowDimensions, View, ViewStyle } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { Ground } from "@/src/components/ground";
import { LogoMark } from "@/src/components/logo";
import { JOURNEY, PIVOT_X, Tree } from "@/src/components/tree";
import { fontSize, fonts, makeStyles, spacing, useTheme } from "@/src/theme";

export const WIDE = 900;
const LEFT = 600;

export function useWide() {
  return useWindowDimensions().width >= WIDE;
}

/** Pagine corte (una domanda, un accesso): su computer i bottoni stanno subito sotto il testo, non in fondo allo schermo. */
export function ShortPage({ children, contentStyle }: { children: ReactNode; contentStyle: StyleProp<ViewStyle> }) {
  if (useWide()) {
    return (
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    );
  }
  return (
    <KeyboardAwareScrollView contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled" bottomOffset={96}>
      {children}
    </KeyboardAwareScrollView>
  );
}

// ---------- l'albero nel riquadro ----------
type PanelTree = { growth: number; bloom: boolean };
let panelTree: PanelTree = { growth: JOURNEY.welcome, bloom: false };
const listeners = new Set<() => void>();

/** La schermata aperta dice al riquadro quanto è cresciuto l'albero (undefined = lascialo com'è). */
export function usePanelTree(growth: number | undefined, bloom = false) {
  useFocusEffect(
    useCallback(() => {
      if (growth === undefined) return;
      panelTree = { growth, bloom };
      listeners.forEach((l) => l());
    }, [growth, bloom]),
  );
}

/** L'albero dentro una schermata: su computer sta nel riquadro, quindi qui non si disegna. */
export function SceneTree(props: Parameters<typeof Tree>[0] & { growth: number }) {
  usePanelTree(props.growth, props.bloom);
  return useWide() ? null : <Tree {...props} />;
}

function Panel({ width, height }: { width: number; height: number }) {
  const styles = useStyles();
  const { growth, bloom } = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => panelTree,
    () => panelTree,
  );
  // La stessa larghezza a ogni tappa: la testa resta ferma, cresce solo l'albero (che ci sta intero anche da grande)
  const treeWidth = Math.round(Math.min(width * 0.8, height * 0.62, 560));
  return (
    <View style={styles.panel}>
      <Ground height={120} />
      <View style={{ marginLeft: -(PIVOT_X - 0.5) * 2 * treeWidth }}>
        <Tree width={treeWidth} frameWidth={treeWidth} growth={growth} bloom={bloom} leaves testID="panel-tree" />
      </View>
    </View>
  );
}

// ---------- la cornice ----------
const PERSON = /^\/($|onboarding|story|account|recovery)/;
const PSY_INSIDE = /^\/psy\/(requests|request|chat|booking|profile|studio|supervision)/;
const MENU = [
  { href: "/psy/requests", label: "Richieste", on: /^\/psy\/(requests|request|chat|booking)/ },
  { href: "/psy/supervision", label: "Supervisione", on: /^\/psy\/supervision/ },
  { href: "/psy/profile", label: "Il mio profilo", on: /^\/psy\/(profile|studio)/ },
] as const;

function columnWidth(path: string) {
  if (/^\/psy\/request\//.test(path)) return 1160;
  if (path === "/admin") return 960;
  return PSY_INSIDE.test(path) ? 760 : 520;
}

/** Avvolge tutte le schermate. La struttura non cambia mai, così ridimensionare la finestra non fa perdere nulla. */
export function DesktopFrame({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const path = usePathname();
  const { width, height } = useWindowDimensions();
  const wide = width >= WIDE;
  const person = wide && PERSON.test(path);
  const left = Math.min(LEFT, Math.round(width * 0.55));
  // Con il margine che le pagine hanno già, il testo comincia dove comincia nella home (14%)
  const side = path === "/" ? 0 : Math.round(left * 0.14) - spacing.xl;
  return (
    <View style={styles.fill}>
      {wide && PSY_INSIDE.test(path) ? (
        <View style={styles.menu} testID="psy-menu">
          <View style={styles.brand}>
            <LogoMark size={28} />
            <Text style={styles.brandText}>AscoltaMente</Text>
          </View>
          {MENU.map((m) => {
            const on = m.on.test(path);
            return (
              <Pressable
                key={m.href}
                testID={`psy-menu${m.href.replace("/psy/", "-")}`}
                accessibilityRole="link"
                aria-current={on ? "page" : undefined}
                onPress={() => router.dismissTo(m.href)}
                style={[styles.menuItem, on && styles.menuItemOn]}
              >
                <Text style={[styles.menuText, on && styles.menuTextOn]}>{m.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <View style={[styles.fill, person && styles.row]}>
        <View style={person ? { width: left, paddingHorizontal: side, backgroundColor: colors.surface } : wide ? [styles.column, { maxWidth: columnWidth(path) }] : styles.fill}>{children}</View>
        {person ? <Panel width={width - left} height={height} /> : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  fill: { flex: 1, backgroundColor: c.surface },
  row: { flexDirection: "row" },
  column: { flex: 1, width: "100%", alignSelf: "center" },
  // verde del riquadro scelto da Stefano il 18/12
  panel: { flex: 1, backgroundColor: "#E6EDE3", alignItems: "center", justifyContent: "flex-end", overflow: "hidden" },
  menu: {
    height: 64,
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing.xl,
    paddingHorizontal: spacing["3xl"],
    backgroundColor: c.surfaceSecondary,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  brand: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginRight: spacing.lg },
  brandText: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  menuItem: { justifyContent: "center", borderBottomWidth: 3, borderBottomColor: "transparent", paddingTop: 3 },
  menuItemOn: { borderBottomColor: c.brandSecondary },
  menuText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.muted },
  menuTextOn: { fontWeight: "700", color: c.brandPrimary },
}));
