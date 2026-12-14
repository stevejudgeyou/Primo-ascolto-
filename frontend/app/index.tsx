import Feather from "@react-native-vector-icons/feather";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, getPersonToken, setPersonToken } from "@/src/api";
import { EmergencyNote, Footer, PrimaryButton } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const BG =
  "https://images.unsplash.com/photo-1791516797058-f4bed8687bb9?crop=entropy&cs=srgb&fm=jpg&q=70&w=900";

const POINTS = [
  { icon: "mic", text: "Racconti fino a 15 minuti, a voce o per iscritto." },
  { icon: "file-text", text: "Rileggi il testo, correggi o togli quello che vuoi." },
  { icon: "user-check", text: "Ti indirizziamo a uno psicologo verificato sull'Albo." },
] as const;

export default function Welcome() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    (async () => {
      const token = await getPersonToken();
      if (token) {
        try {
          const me = await api("/persons/me", { auth: true });
          if (me.token) await setPersonToken(me.token); // resta collegato finché usa l'app
          const cs = me.current_session;
          router.replace(
            !me.consent
              ? "/onboarding/consent"
              : cs?.status === "recorded"
                ? "/story/sent"
                : cs
                  ? cs.mode === "audio"
                    ? "/story/record"
                    : "/story/write"
                  : "/onboarding/done",
          );
          return;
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
        <View style={[styles.hero, { paddingTop: insets.top + spacing["2xl"] }]}>
          <Image source={{ uri: BG }} style={StyleSheet_absolute} contentFit="cover" transition={400} />
          <View style={styles.heroOverlay} />
          <Text style={styles.kicker}>PRIMO ASCOLTO</Text>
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
        <PrimaryButton testID="welcome-start-button" label="Inizia" onPress={() => router.push("/onboarding/age")} />
        <PrimaryButton testID="welcome-psy-button" label="Sei psicologa o psicologo? Entra qui" variant="ghost" onPress={() => router.push("/psy/login")} />
      </Footer>
    </View>
  );
}

const StyleSheet_absolute = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center" },
  hero: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing["2xl"],
    minHeight: 280,
    justifyContent: "flex-end",
    overflow: "hidden",
    borderBottomLeftRadius: radius.lg,
    borderBottomRightRadius: radius.lg,
  },
  heroOverlay: { ...StyleSheet_absolute, backgroundColor: c.surface, opacity: 0.35 },
  kicker: { fontFamily: fonts.text, fontSize: fontSize.sm, letterSpacing: 2, color: c.onBrandTertiary, marginBottom: spacing.sm },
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