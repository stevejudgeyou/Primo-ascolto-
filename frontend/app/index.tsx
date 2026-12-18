import Feather from "@react-native-vector-icons/feather";
import { Href, router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, getPersonToken, setPersonToken } from "@/src/api";
import { LogoMark } from "@/src/components/logo";
import { JOURNEY, Tree } from "@/src/components/tree";
import { EmergencyNote, Footer, PrimaryButton } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const POINTS = [
  { icon: "mic", text: "Racconti fino a 15 minuti, a voce o per iscritto." },
  { icon: "file-text", text: "Rileggi il testo, correggi o togli quello che vuoi." },
  { icon: "user-check", text: "Ti indirizziamo a uno psicologo verificato sull'Albo." },
] as const;

export default function Welcome() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const treeWidth = Math.min(width - spacing.xl * 2, 230);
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

  return (
    <View style={styles.root} testID="welcome-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <View style={[styles.hero, { paddingTop: insets.top + spacing.xl }]}>
          <View style={styles.tree}>
            <Tree width={treeWidth} growth={JOURNEY.welcome} leaves testID="welcome-tree" />
          </View>
          <View style={styles.brand} testID="welcome-brand">
            <LogoMark size={28} />
            <Text style={styles.kicker}>RADURA · IL PRIMO ASCOLTO</Text>
          </View>
          <Text style={styles.title}>Un primo passo, al tuo ritmo.</Text>
        </View>
        <View style={styles.body}>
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
        </View>
      </ScrollView>
      <Footer>
        {resume ? (
          <PrimaryButton testID="welcome-resume-button" label="Riprendi da dove eri" onPress={() => router.push(resume)} />
        ) : (
          <PrimaryButton testID="welcome-start-button" label="Inizia" onPress={() => router.push("/onboarding/age")} />
        )}
        <PrimaryButton testID="welcome-psy-button" label="Sei psicologa o psicologo? Entra qui" variant="ghost" onPress={() => router.push("/psy/login")} />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center" },
  hero: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  tree: { alignItems: "center", marginBottom: spacing.xl },
  brand: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  kicker: { fontFamily: fonts.text, fontSize: fontSize.sm, letterSpacing: 2, color: c.onBrandTertiary },
  title: { fontFamily: fonts.display, fontSize: 34, lineHeight: 42, color: c.onSurface, fontWeight: "500" },
  body: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl, gap: spacing.lg },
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