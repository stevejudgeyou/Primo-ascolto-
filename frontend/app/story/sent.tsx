import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, setPersonToken } from "@/src/api";
import { EmergencyScreen } from "@/src/components/emergency";
import { AccountLink, DeleteNotice } from "@/src/components/retention";
import { EmergencyNote, ErrorText, Footer, PrimaryButton } from "@/src/components/ui";
import { fmt, StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const POLL_MS = 3000;

export default function StorySent() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [s, setS] = useState<StorySession | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");
  const [emergencyDone, setEmergencyDone] = useState(false);

  const load = useCallback(() => api<StorySession>("/sessions/current", { auth: true }).then(setS), []);

  useEffect(() => {
    load().catch(() => router.replace("/"));
  }, [load]);

  // Step 3: finché la trascrizione è in corso, ricontrolla ogni pochi secondi
  const pending = s?.mode === "audio" && (!s.transcript || s.transcript.status === "pending");
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => load().catch(() => {}), POLL_MS);
    return () => clearInterval(t);
  }, [pending, load]);

  async function retry() {
    if (!s) return;
    setRetrying(true);
    setError("");
    try {
      setS(await api<StorySession>(`/sessions/${s.id}/transcribe`, { method: "POST", auth: true }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setRetrying(false);
    }
  }

  // Racconto audio: il controllo del pericolo avviene all'arrivo della trascrizione, prima di "Rileggi"
  const showEmergency = !!s && s.mode === "audio" && s.risk.detected && !emergencyDone;
  async function closeEmergency() {
    setEmergencyDone(true);
    if (s) await api(`/sessions/${s.id}/emergency`, { method: "POST", auth: true, body: { choice: "continue", at_s: s.audio?.duration_s ?? 0 } }).catch(() => {});
  }

  const parts =
    s?.mode === "text"
      ? s.text_parts.map((p) => ({ idx: p.idx, start_s: p.start_s, text: p.text }))
      : s?.transcript?.status === "done"
        ? s.transcript.parts
        : [];

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing["2xl"] }]} testID="story-sent-screen">
      <EmergencyScreen visible={showEmergency} onContinue={closeEmergency} continueLabel="Ho capito, continua" />
      <ScrollView contentContainerStyle={styles.content}>
        <Animated.View entering={FadeIn.duration(500)} style={{ gap: spacing.lg }}>
          <View style={styles.icon}>
            <Feather name="check" size={28} color={colors.onBrandTertiary} />
          </View>
          <Text style={styles.title}>Il tuo racconto è stato salvato.</Text>
          {s ? (
            <View style={styles.card} testID="story-sent-summary">
              <Text style={styles.cardLabel}>
                {s.mode === "text" ? "Racconto scritto" : s.audio?.deleted_at ? "Registrazione audio (cancellata dopo la conferma del testo)" : "Registrazione audio cifrata"}
              </Text>
              <Text style={styles.cardValue}>
                {s.mode === "audio" && s.audio ? `Durata ${fmt(s.audio.duration_s)}` : `${s.text_parts.length} ${s.text_parts.length === 1 ? "parte" : "parti"}`}
              </Text>
            </View>
          ) : null}
        </Animated.View>

        {pending ? (
          <View style={styles.status} testID="story-transcript-pending">
            <ActivityIndicator color={colors.brandPrimary} />
            <Text style={styles.body}>Stiamo trascrivendo il tuo racconto. Può volerci qualche minuto: puoi restare qui.</Text>
          </View>
        ) : null}

        {s?.transcript?.status === "error" ? (
          <View style={styles.status} testID="story-transcript-error">
            <Text style={styles.body}>La trascrizione non è riuscita. Il tuo audio è al sicuro: puoi riprovare.</Text>
            <PrimaryButton testID="story-transcript-retry-button" label="Riprova la trascrizione" loading={retrying} onPress={retry} />
          </View>
        ) : null}
        <ErrorText testID="story-sent-error" message={error} />

        {parts.length > 0 ? (
          <View style={{ gap: spacing.sm }} testID="story-transcript">
            <Text style={styles.sectionTitle}>Il tuo racconto, in parti</Text>
            <Text style={styles.small}>Con &quot;Rileggi&quot; puoi correggere parole e togliere le parti che non vuoi condividere.</Text>
            {parts.map((p) => (
              <View key={p.idx} style={styles.part} testID={`story-transcript-part-${p.idx}`}>
                {s?.mode === "audio" ? <Text style={styles.partTime}>{fmt(p.start_s)}</Text> : null}
                <Text style={styles.partText}>{p.text}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {s && !s.review?.confirmed_at ? <DeleteNotice deleteAt={s.delete_at} testID="story-sent-delete-notice" /> : null}
        <EmergencyNote testID="story-sent-emergency-112" />
        <AccountLink testID="story-sent-account-link" />
      </ScrollView>
      <Footer>
        <PrimaryButton
          testID="story-sent-next-button"
          label={s?.review?.confirmed_at ? "Vedi il racconto confermato" : "Rileggi il racconto"}
          disabled={parts.length === 0}
          onPress={() => router.push("/story/review")}
        />
        <PrimaryButton
          testID="story-sent-reset-button"
          label="Ricomincia (solo per prova)"
          variant="ghost"
          onPress={async () => {
            await setPersonToken(null);
            router.replace("/");
          }}
        />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl, gap: spacing.lg },
  icon: { width: 56, height: 56, borderRadius: radius.pill, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, padding: spacing.lg, gap: spacing.xs },
  cardLabel: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  cardValue: { fontFamily: fonts.text, fontSize: fontSize.lg, color: c.onSurface, fontWeight: "600" },
  status: { gap: spacing.md, alignItems: "flex-start" },
  sectionTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  part: { flexDirection: "row", gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.divider },
  partTime: {
    fontFamily: fonts.text,
    fontSize: fontSize.sm,
    color: c.onBrandTertiary,
    backgroundColor: c.brandTertiary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    alignSelf: "flex-start",
    overflow: "hidden",
    fontVariant: ["tabular-nums"],
  },
  partText: { flex: 1, fontFamily: fonts.display, fontSize: fontSize.lg, lineHeight: 24, color: c.onSurface },
}));
