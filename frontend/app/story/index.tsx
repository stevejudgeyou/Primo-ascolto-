import Feather from "@react-native-vector-icons/feather";
import { h1 } from "@/src/a11y";
import { HeadScene } from "@/src/components/head-scene";
import { JOURNEY } from "@/src/components/tree";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { api } from "@/src/api";
import { ShortPage } from "@/src/components/desktop";
import { ErrorText, Footer, PROGRESS, TopBar } from "@/src/components/ui";
import { StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const MODES = [
  { mode: "audio", icon: "mic", title: "Parla", text: "Registra fino a 15 minuti. Puoi mettere in pausa e riprendere." },
  { mode: "text", icon: "edit-3", title: "Scrivi", text: "Scrivi il tuo racconto a parti, per un massimo di 15 minuti." },
] as const;

export default function ChooseMode() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  // Racconto già inviato: non si può sceglierne un altro
  useEffect(() => {
    api<StorySession | null>("/sessions/current", { auth: true })
      .then((s) => s?.status === "recorded" && router.replace("/story/sent"))
      .catch(() => router.replace("/"));
  }, []);

  async function choose(mode: "audio" | "text") {
    setBusy(mode);
    setError("");
    try {
      const s = await api<StorySession>("/sessions", { method: "POST", auth: true, body: { mode } });
      router.push(s.mode === "audio" ? "/story/record" : "/story/write");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={styles.root} testID="story-mode-screen">
      <TopBar progress={PROGRESS.storyMode} testID="story-mode-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Text {...h1} style={styles.title}>Come preferisci raccontare?</Text>
        <Text style={styles.body}>
          Hai fino a 15 minuti. Racconta quello che vuoi: sullo schermo troverai degli spunti, ma non devi seguirli per forza.
        </Text>
        {MODES.map((m) => (
          <Pressable
            key={m.mode}
            testID={`story-mode-${m.mode}-button`} accessibilityRole="button"
            disabled={busy !== null}
            onPress={() => choose(m.mode)}
            style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.98 }] }, busy === m.mode && styles.cardBusy]}
          >
            <View style={styles.icon}>
              <Feather name={m.icon} size={22} color={colors.onWarm} />
            </View>
            <View style={{ flex: 1, gap: spacing.xs }}>
              <Text style={styles.cardTitle}>{m.title}</Text>
              <Text style={styles.cardText}>{m.text}</Text>
            </View>
            <Feather name="chevron-right" size={20} color={colors.muted} />
          </Pressable>
        ))}
        <ErrorText testID="story-mode-error" message={error} />
        <Text style={styles.small}>
          L&apos;intelligenza artificiale non fa diagnosi: riassume quello che racconti, e può sbagliare. Per questo lo psicologo riceve anche il racconto riletto da te.
        </Text>
        <HeadScene growth={JOURNEY.storyStart} testID="story-mode-tree" />
      </ShortPage>
      <Footer ground emergencyID="story-mode-emergency-112" fullNote />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.lg },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
    minHeight: 88,
  },
  cardBusy: { borderColor: c.brandPrimary },
  icon: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: c.warmStrong, alignItems: "center", justifyContent: "center" },
  cardTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  cardText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
}));
