import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewRef, KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { EmergencyScreen } from "@/src/components/emergency";
import { PromptTicker } from "@/src/components/prompt-ticker";
import { EmergencyNote, ErrorText, PrimaryButton, TopBar } from "@/src/components/ui";
import { fmt, MAX_STORY_S, routeForSession, StorySession, TextPart } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function WriteStory() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [id, setId] = useState<string | null>(null);
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const [parts, setParts] = useState<TextPart[] | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState("");
  const [emergencyAt, setEmergencyAt] = useState<number | null>(null);
  const partStart = useRef<number | null>(null);
  const timeUp = elapsed >= MAX_STORY_S;

  useEffect(() => {
    api<StorySession>("/sessions/current", { auth: true })
      .then((s) => {
        const redirect = routeForSession(s, "text");
        if (redirect) return router.replace(redirect as any);
        setId(s!.id);
        setParts(s!.text_parts);
        const last = s?.text_parts.at(-1);
        if (last) setElapsed(Math.min(MAX_STORY_S, Math.ceil(last.start_s)));
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!running || timeUp) return;
    const t = setInterval(() => setElapsed((e) => Math.min(MAX_STORY_S, e + 1)), 1000);
    return () => clearInterval(t);
  }, [running, timeUp]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s !== "active" && setRunning(false));
    return () => sub.remove();
  }, []);

  function onChange(v: string) {
    if (!running && !timeUp) setRunning(true);
    if (v.trim() && partStart.current === null) partStart.current = elapsed;
    if (!v.trim()) partStart.current = null;
    setText(v);
  }

  async function send() {
    const t = text.trim();
    if (!t || sending || !id) return;
    setSending(true);
    setError("");
    try {
      const part = await api<TextPart & { risk: boolean }>(`/sessions/${id}/text-parts`, {
        method: "POST",
        auth: true,
        body: { text: t, start_s: partStart.current ?? elapsed },
      });
      setParts((p) => [...(p ?? []), part]);
      setText("");
      partStart.current = null;
      if (part.risk) {
        // Parole di pericolo: schermata di emergenza subito, tempo in pausa
        setRunning(false);
        setEmergencyAt(elapsed);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  async function emergencyChoice(choice: "continue" | "stop") {
    const at_s = emergencyAt ?? elapsed;
    setEmergencyAt(null);
    if (id) await api(`/sessions/${id}/emergency`, { method: "POST", auth: true, body: { choice, at_s } }).catch(() => {});
    if (choice === "stop") await finish();
  }

  async function finish() {
    if (!id) return;
    setFinishing(true);
    setError("");
    try {
      await api(`/sessions/${id}/finish`, { method: "POST", auth: true });
      router.replace("/story/sent");
    } catch (e: any) {
      setError(e.message);
      setFinishing(false);
    }
  }

  if (parts === null) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="write-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  return (
    <View style={styles.root} testID="write-screen">
      <EmergencyScreen visible={emergencyAt !== null} onContinue={() => emergencyChoice("continue")} onStop={() => emergencyChoice("stop")} />
      <TopBar testID="write-topbar" />
      <View style={styles.timerRow}>
        <View>
          <Text style={styles.timerLabel}>{timeUp ? "Tempo terminato" : running ? "Tempo rimasto" : "In pausa"}</Text>
          <Text style={styles.timer} testID="write-timer">
            {fmt(MAX_STORY_S - elapsed)}
          </Text>
        </View>
        <Pressable
          testID="write-pause-button"
          disabled={timeUp}
          onPress={() => setRunning((r) => !r)}
          style={[styles.pauseBtn, timeUp && { opacity: 0.4 }]}
          accessibilityLabel={running ? "Pausa" : "Riprendi"}
        >
          <Feather name={running ? "pause" : "play"} size={18} color={colors.onSurface} />
          <Text style={styles.pauseText}>{running ? "Pausa" : "Riprendi"}</Text>
        </Pressable>
      </View>
      <KeyboardAwareScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={120}>
        <PromptTicker elapsedS={elapsed} testID="write-prompts" />
        {parts.length === 0 ? (
          <Text style={styles.hint}>Scrivi una parte alla volta e inviala. Ogni parte viene salvata con il minuto in cui hai iniziato a scriverla.</Text>
        ) : (
          parts.map((p) => (
            <View key={p.idx} style={styles.part} testID={`write-part-${p.idx}`}>
              <Text style={styles.partTime}>{fmt(p.start_s)}</Text>
              <Text style={styles.partText}>{p.text}</Text>
            </View>
          ))
        )}
        <ErrorText testID="write-error" message={error} />
        {confirm ? (
          <View style={styles.confirm} testID="write-confirm-panel">
            <Text style={styles.confirmTitle}>Vuoi terminare il racconto?</Text>
            <Text style={styles.hint}>Dopo l&apos;invio non potrai aggiungere altre parti. Nel prossimo passo potrai rileggere il testo.</Text>
            <PrimaryButton testID="write-confirm-send-button" label="Termina e invia" loading={finishing} onPress={finish} />
            <PrimaryButton testID="write-confirm-continue-button" label="Continua a scrivere" variant="ghost" onPress={() => setConfirm(false)} />
          </View>
        ) : null}
        <EmergencyNote testID="write-emergency-112" />
      </KeyboardAwareScrollView>
      <KeyboardStickyView offset={{ opened: insets.bottom }}>
        <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.md }]}>
          <View style={styles.inputRow}>
            <TextInput
              testID="write-input"
              value={text}
              onChangeText={onChange}
              editable={!timeUp}
              multiline
              maxLength={2000}
              placeholder={timeUp ? "Il tempo è terminato: invia l'ultima parte o premi Ho finito" : "Scrivi qui…"}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
            <Pressable
              testID="write-send-part-button"
              accessibilityLabel="Invia questa parte"
              disabled={!text.trim() || sending}
              onPress={send}
              style={[styles.sendBtn, !text.trim() && { opacity: 0.4 }]}
            >
              {sending ? <ActivityIndicator color={colors.onBrandPrimary} /> : <Feather name="arrow-up" size={22} color={colors.onBrandPrimary} />}
            </Pressable>
          </View>
          <PrimaryButton
            testID="write-finish-button"
            label="Ho finito"
            variant="ghost"
            disabled={parts.length === 0 || confirm}
            onPress={() => {
              setRunning(false);
              setConfirm(true);
              // il pannello di conferma compare in fondo: portalo in vista sui telefoni piccoli
              setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
            }}
          />
        </View>
      </KeyboardStickyView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  timerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  timerLabel: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, letterSpacing: 1, textTransform: "uppercase" },
  timer: { fontFamily: fonts.text, fontSize: 36, fontWeight: "300", color: c.onSurface, fontVariant: ["tabular-nums"] },
  pauseBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.borderStrong,
  },
  pauseText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.onSurface, fontWeight: "600" },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  hint: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 21, color: c.muted },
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
  confirm: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  confirmTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  composer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.divider, gap: spacing.sm },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 140,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontFamily: fonts.text,
    fontSize: fontSize.lg,
    color: c.onSurface,
  },
  sendBtn: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
}));
