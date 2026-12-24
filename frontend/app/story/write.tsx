// Racconto scritto. Revisione grafica (dicembre 2026): niente conto alla rovescia, che mette fretta.
// Il tempo (massimo 15 minuti) conta solo mentre la persona scrive davvero: dopo 20 secondi senza
// toccare la tastiera si ferma da solo. Il limite compare solo negli ultimi 3 minuti.
// In cima l'albero cresce a ogni parte inviata.
import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewRef, KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { h1, h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { EmergencyScreen } from "@/src/components/emergency";
import { PromptTicker } from "@/src/components/prompt-ticker";
import { SceneTree } from "@/src/components/desktop";
import { storyGrowth } from "@/src/components/tree";
import { EmergencyLine, ErrorText, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { MAX_STORY_S, routeForSession, StorySession, TextPart } from "@/src/story";
import { clearDraft, loadDraft, saveDraft } from "@/src/story-draft";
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
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeUp = elapsed >= MAX_STORY_S;
  const leftMin = Math.ceil((MAX_STORY_S - elapsed) / 60);

  useEffect(() => {
    api<StorySession>("/sessions/current", { auth: true })
      .then((s) => {
        const redirect = routeForSession(s, "text");
        if (redirect) return router.replace(redirect as any);
        setId(s!.id);
        setParts(s!.text_parts);
        const last = s?.text_parts.at(-1);
        const spent = last ? Math.min(MAX_STORY_S, Math.ceil(last.start_s)) : 0;
        setElapsed(spent);
        // Pagina ricaricata o schermata riaperta: ritrova quello che stava scrivendo
        const draft = loadDraft(s!.id);
        if (draft) {
          setText(draft);
          partStart.current = spent;
        }
        // App chiusa prima di vedere i numeri di emergenza: li mostriamo adesso
        if (s!.risk.emergency_due) setEmergencyAt(last?.start_s ?? 0);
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
    return () => {
      sub.remove();
      if (idle.current) clearTimeout(idle.current);
    };
  }, []);

  function onChange(v: string) {
    if (!running && !timeUp) setRunning(true);
    // Chi si ferma a pensare non consuma tempo
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => setRunning(false), IDLE_MS);
    if (v.trim() && partStart.current === null) partStart.current = elapsed;
    if (!v.trim()) partStart.current = null;
    setText(v);
    if (id) saveDraft(id, v);
  }

  /** Manda la parte scritta. Restituisce true solo se è salvata e senza parole di pericolo. */
  async function send(): Promise<boolean> {
    const t = text.trim();
    if (!t || sending || !id) return false;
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
      clearDraft();
      partStart.current = null;
      if (part.risk) {
        // Parole di pericolo: schermata di emergenza subito, tempo in pausa
        setRunning(false);
        setEmergencyAt(elapsed);
        return false;
      }
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setSending(false);
    }
  }

  async function emergencyChoice(choice: "continue" | "stop") {
    const at_s = emergencyAt ?? elapsed;
    setEmergencyAt(null);
    if (id) await api(`/sessions/${id}/emergency`, { method: "POST", auth: true, body: { choice, at_s, moment: "story" } }).catch(() => {});
    if (choice === "stop") await finish();
  }

  async function finish() {
    if (!id) return;
    // Il testo ancora nel riquadro si manda prima di chiudere: così non si perde e passa dal controllo del pericolo
    if (text.trim() && !(await send())) return setConfirm(false);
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
      <TopBar progress={PROGRESS.story} testID="write-topbar" />
      <View style={styles.header}>
        <SceneTree width={112} lights={false} growth={storyGrowth(parts.length / GROWN_AT)} testID={`write-tree-${Math.min(parts.length, GROWN_AT)}`} />
        <View style={styles.headerText}>
          <Text {...h1} style={styles.headerTitle}>Il tuo racconto</Text>
          <Text style={styles.headerSub} testID="write-time-note">
            {timeUp
              ? "Hai usato tutto il tempo: invia l'ultima parte o premi Ho finito."
              : leftMin <= 3
                ? `Restano circa ${leftMin} ${leftMin === 1 ? "minuto" : "minuti"} di scrittura.`
                : "Prenditi il tempo che ti serve. Mentre pensi, il tempo si ferma."}
          </Text>
        </View>
      </View>
      <KeyboardAwareScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={120}>
        <PromptTicker elapsedS={elapsed} testID="write-prompts" />
        {parts.length === 0 ? (
          <Text style={styles.hint}>Scrivi una parte alla volta e inviala con la freccia. A ogni parte l&apos;albero cresce un po&apos;.</Text>
        ) : (
          parts.map((p) => (
            <View key={p.idx} style={styles.part} testID={`write-part-${p.idx}`}>
              <View style={styles.partMark} />
              <Text style={styles.partText}>{p.text}</Text>
            </View>
          ))
        )}
        <ErrorText testID="write-error" message={error} />
        {confirm ? (
          <View style={styles.confirm} testID="write-confirm-panel">
            <Text {...h2} style={styles.confirmTitle}>Vuoi terminare il racconto?</Text>
            <Text style={styles.hint}>Poi non potrai aggiungere altre parti, ma potrai rileggere e togliere quello che vuoi. Nessuno psicologo lo legge finché non lo scegli tu.</Text>
            <PrimaryButton testID="write-confirm-send-button" label="Termina il racconto" loading={finishing} onPress={finish} />
            <PrimaryButton testID="write-confirm-continue-button" label="Continua a scrivere" variant="ghost" onPress={() => setConfirm(false)} />
          </View>
        ) : null}
      </KeyboardAwareScrollView>
      <KeyboardStickyView offset={{ opened: insets.bottom }}>
        <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.xs }]}>
          <View style={styles.inputRow}>
            <TextInput
              testID="write-input"
              aria-label="Il tuo racconto, scrivi una parte alla volta"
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
            disabled={(parts.length === 0 && !text.trim()) || confirm}
            onPress={() => {
              setRunning(false);
              setConfirm(true);
              // il pannello di conferma compare in fondo: portalo in vista sui telefoni piccoli
              setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
            }}
          />
          <EmergencyLine testID="write-emergency-112" />
        </View>
      </KeyboardStickyView>
    </View>
  );
}

const IDLE_MS = 20_000;
const GROWN_AT = 6; // dopo 6 parti l'albero è cresciuto del tutto


const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  headerText: { flex: 1, gap: spacing.xs },
  headerTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  headerSub: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 19, color: c.muted },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  hint: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 21, color: c.muted },
  part: { flexDirection: "row", gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.divider },
  // una piccola foglia al posto del minuto, che per chi scrive non significa nulla
  partMark: { width: 10, height: 10, marginTop: 8, borderTopLeftRadius: 10, borderBottomRightRadius: 10, backgroundColor: c.brandTertiary },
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
