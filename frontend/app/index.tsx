import Feather from "@react-native-vector-icons/feather";
import { Href, router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, getPersonToken, setPersonToken } from "@/src/api";
import { LogoMark } from "@/src/components/logo";
import { JOURNEY, PIVOT_X, Tree } from "@/src/components/tree";
import { EmergencyNote, Footer, PrimaryButton } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

// Verdi dello sfondo da cui sale la testa (scelti da Stefano il 18/12).
const PANEL = "#E6EDE3";
const GROUND = "#D3E0CC";

const POINTS = [
  { icon: "mic", text: "Racconti fino a 15 minuti, a voce o per iscritto." },
  { icon: "file-text", text: "Rileggi il testo, correggi o togli quello che vuoi." },
  { icon: "user-check", text: "Ti indirizziamo a uno psicologo verificato sull'Albo." },
] as const;

export default function Welcome() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // Telefono: testo in alto e la testa che sale da sopra i bottoni.
  // Computer (>= 900 px): due colonne, testo a sinistra e la testa in un
  // riquadro verde chiaro a destra.
  const wide = width >= 900;
  const treeWidth = wide
    ? Math.round(Math.min((width - 600) * 0.78, height * 0.7, 560))
    : Math.round(Math.min(width * 0.56, 230, height * 0.26));
  const [checking, setChecking] = useState(true);
  // La home si apre sempre (anche con la freccia indietro o scrivendo l'indirizzo):
  // chi ha già iniziato trova "Riprendi da dove eri" invece di "Inizia".
  const [resume, setResume] = useState<Href | null>(null);

  useEffect(() => {
    (async () => {
      const token = await getPersonToken();
      if (token) {
        try {
          const me = await api("/persons/me", { auth: true });
          if (me.token) await setPersonToken(me.token); // resta collegato finché usa l'app
          const cs = me.current_session;
          const next: Href =
            !me.consent
              ? "/onboarding/consent"
              : cs?.status === "recorded"
                ? "/story/sent"
                : cs
                  ? cs.mode === "audio"
                    ? "/story/record"
                    : "/story/write"
                  : "/onboarding/done";
          setResume(next);
        } catch {
          await setPersonToken(null);
        }
      }
      setChecking(false);
    })();
  }, []);

  if (checking) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={colors.brandPrimary} />
      </View>
    );
  }

  const tree = (
    <View style={{ marginLeft: -(PIVOT_X - 0.5) * 2 * treeWidth }}>
      <Tree width={treeWidth} frameWidth={treeWidth} growth={JOURNEY.welcome} leaves testID="welcome-tree" />
    </View>
  );
  const intro = (
    <>
      <View style={styles.brand} testID="welcome-brand">
        <LogoMark size={28} />
        <Text style={styles.kicker}>AscoltaMente · il primo ascolto</Text>
      </View>
      <Text style={[styles.title, wide && styles.titleWide]}>
        {wide ? "Un primo passo,\nal tuo ritmo." : "Un primo passo, al tuo ritmo."}
      </Text>
      <Text style={styles.lead}>
        Racconta cosa stai vivendo. Ti aiutiamo a trovare lo psicologo più adatto a te.
      </Text>
      {POINTS.map((p, i) => (
        <Animated.View key={p.icon} entering={FadeInDown.delay(120 * i).duration(400)} style={styles.point}>
          <View style={styles.pointIcon}>
            <Feather name={p.icon} size={18} color={colors.onBrandTertiary} />
          </View>
          <Text style={styles.pointText}>{p.text}</Text>
        </Animated.View>
      ))}
      <Text style={styles.small}>
        L&apos;intelligenza artificiale non fa diagnosi: riporta solo ciò che dici, indicando il punto del racconto.
      </Text>
      <EmergencyNote testID="welcome-emergency-112" />
    </>
  );
  const buttons = (
    <>
      {resume ? (
        <PrimaryButton testID="welcome-resume-button" label="Riprendi da dove eri" onPress={() => router.push(resume)} />
      ) : (
        <PrimaryButton testID="welcome-start-button" label="Inizia" onPress={() => router.push("/onboarding/age")} />
      )}
      <PrimaryButton testID="welcome-psy-button" label="Sei psicologa o psicologo? Entra qui" variant="ghost" onPress={() => router.push("/psy/login")} />
    </>
  );

  if (wide) {
    return (
      <View style={[styles.root, styles.row]} testID="welcome-screen">
        <ScrollView style={styles.leftCol} contentContainerStyle={styles.leftContent}>
          <View style={styles.leftInner}>
            {intro}
            <View style={styles.wideButtons}>{buttons}</View>
          </View>
        </ScrollView>
        <View style={styles.panel}>
          <Ground height={120} from={GROUND} to={PANEL} />
          {tree}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root} testID="welcome-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <View style={[styles.body, { paddingTop: insets.top + spacing.xl }]}>{intro}</View>
      </ScrollView>
      {/* La testa resta ferma sopra i bottoni; il testo scorre sopra di lei. */}
      <View style={styles.phoneScene}>
        <Ground height={40} from={GROUND} to={colors.surface} />
        {tree}
      </View>
      <Footer flat>{buttons}</Footer>
    </View>
  );
}

/** Terreno: una sfumatura verde che sale dal basso e svanisce nello sfondo. */
function Ground({ height, from, to }: { height: number; from: string; to: string }) {
  return (
    <Svg width="100%" height={height} style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
      <Defs>
        <LinearGradient id="ground" x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor={from} stopOpacity={1} />
          <Stop offset="1" stopColor={to} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height={height} fill="url(#ground)" />
    </Svg>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row" },
  leftCol: { width: 600, flexGrow: 0 },
  leftContent: { flexGrow: 1, justifyContent: "center", paddingLeft: 96, paddingRight: 40, paddingVertical: spacing["3xl"] },
  leftInner: { maxWidth: 460, gap: spacing.lg },
  wideButtons: { marginTop: spacing.md, gap: spacing.sm },
  panel: { flex: 1, backgroundColor: PANEL, alignItems: "center", justifyContent: "flex-end", overflow: "hidden" },
  phoneScene: { alignItems: "center", justifyContent: "flex-end" },
  brand: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  kicker: { fontFamily: fonts.text, fontSize: fontSize.sm, letterSpacing: 2, color: c.onBrandTertiary },
  title: { fontFamily: fonts.display, fontSize: 34, lineHeight: 42, color: c.onSurface, fontWeight: "500" },
  titleWide: { fontSize: 48, lineHeight: 53 },
  body: { paddingHorizontal: spacing.xl, gap: spacing.lg },
  lead: { fontFamily: fonts.display, fontSize: fontSize.xl, lineHeight: 30, color: c.onSurface },
  point: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  pointIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: c.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  pointText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 22, color: c.onSurface },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
}));