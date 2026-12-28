import Feather from "@react-native-vector-icons/feather";
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { router, usePreventRemove } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

import { h1, h2 } from "@/src/a11y";
import { api, API_BASE, getPersonToken } from "@/src/api";
import { PromptTicker } from "@/src/components/prompt-ticker";
import { SceneTree } from "@/src/components/desktop";
import { storyGrowth } from "@/src/components/tree";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { ErrorText, Footer, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { fmt, MAX_STORY_S, routeForSession, StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { uploadForm } from "@/src/utils/upload";

const RECORD_GROWN_S = 5 * 60; // dopo 5 minuti di racconto l'albero è cresciuto del tutto

type Phase = "checking" | "permission" | "blocked" | "ready" | "recording" | "paused" | "confirm" | "leave" | "uploading" | "upload-error" | "sent";

class UploadError extends Error {}

function RecordStory() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [id, setId] = useState<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<Phase>("checking");
  const [askedOnce, setAskedOnce] = useState(false);
  const [error, setError] = useState("");
  const [uploadFailed, setUploadFailed] = useState(false); // audio finito ma non ancora arrivato al server
  const leaveNow = useRef<(() => void) | null>(null);
  const recorded = useRef<{ uri: string; duration: number } | null>(null);

  // Appena la registrazione parte la pagina scorre quel tanto che basta per mostrare gli spunti (richiesta di Stefano):
  // sui telefoni restavano sotto lo schermo. Non scorre più del necessario, così tempo e Pausa restano in vista.
  const view = useRef({ top: 0, height: 0 });
  const prompts = useRef({ y: 0, height: 0 });
  const showPrompts = useCallback(() => {
    const y = prompts.current.y + prompts.current.height + spacing.md - view.current.height;
    if (view.current.height && y > view.current.top) scrollRef.current?.scrollTo({ y, animated: true });
  }, []);
  useEffect(() => {
    if (phase !== "recording") return;
    const t = setTimeout(showPrompts, 150); // dopo che è comparso "Ho finito", che toglie spazio alla pagina
    return () => clearTimeout(t);
  }, [phase, showPrompts]);

  const elapsedS = Math.min(MAX_STORY_S, (state.durationMillis ?? 0) / 1000);
  const remainingS = MAX_STORY_S - elapsedS;

  useEffect(() => {
    api<StorySession>("/sessions/current", { auth: true })
      .then(async (s) => {
        const redirect = routeForSession(s, "audio");
        if (redirect) return router.replace(redirect as any);
        setId(s!.id);
        const p = await getRecordingPermissionsAsync();
        setPhase(p.granted ? "ready" : "permission");
      })
      .catch((e) => setError(e.message));
  }, []);

  // In Expo Go the recording cannot continue in background: pause it so nothing is lost.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active" && recorder.isRecording) {
        recorder.pause();
        setPhase("paused");
      }
    });
    return () => sub.remove();
  }, [recorder]);

  // Time is over: stop automatically.
  useEffect(() => {
    if (phase === "recording" && elapsedS >= MAX_STORY_S) stopAndUpload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsedS, phase]);

  // Tornare indietro (freccia, tasto del telefono, browser) farebbe perdere l'audio: prima chiediamo.
  // Durante l'invio si aspetta e basta: dura poco e lo stato è già scritto nella pagina.
  const unsaved =
    phase === "uploading" ||
    phase === "leave" ||
    (phase === "upload-error" && uploadFailed) ||
    ((phase === "recording" || phase === "paused" || phase === "confirm") && elapsedS >= 1);
  const allowLeaving = usePreventRemove(unsaved, ({ repeat }) => {
    if (phase === "uploading") return;
    if (recorder.isRecording) recorder.pause();
    leaveNow.current = repeat;
    setPhase("leave");
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
  });

  function leave() {
    setPhase("ready");
    leaveNow.current?.();
  }

  async function askPermission() {
    const p = await requestRecordingPermissionsAsync();
    setAskedOnce(true);
    if (p.granted) setPhase("ready");
    else if (!p.canAskAgain || askedOnce) setPhase("blocked");
    else setPhase("permission");
  }

  async function start() {
    setError("");
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase("recording");
    } catch {
      setError("Non riesco ad avviare il microfono. Riprova o scegli di scrivere.");
    }
  }

  function pause() {
    recorder.pause();
    setPhase("paused");
  }

  function resume() {
    recorder.record();
    setPhase("recording");
  }

  function askFinish() {
    if (recorder.isRecording) recorder.pause();
    setPhase("confirm");
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
  }

  async function stopAndUpload() {
    setPhase("uploading");
    const duration = (recorder.getStatus().durationMillis ?? state.durationMillis) / 1000;
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
    } catch {}
    if (!recorder.uri) {
      setError("La registrazione non è stata salvata. Riprova.");
      setPhase("upload-error");
      return;
    }
    recorded.current = { uri: recorder.uri, duration: Math.max(1, Math.min(MAX_STORY_S, duration)) };
    upload();
  }

  async function upload() {
    if (!recorded.current || !id) return;
    setPhase("uploading");
    setError("");
    try {
      const token = await getPersonToken();
      const isWeb = Platform.OS === "web";
      const res = await uploadForm(`${API_BASE}/sessions/${id}/audio`, {
        headers: { Authorization: `Bearer ${token}` },
        fields: { duration_s: String(recorded.current.duration) },
        files: {
          file: { uri: recorded.current.uri, name: isWeb ? "racconto.webm" : "racconto.m4a", mimeType: isWeb ? "audio/webm" : "audio/mp4" },
        },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new UploadError(typeof body.detail === "string" ? body.detail : "Invio non riuscito");
      }
      setPhase("sent");
      allowLeaving();
      router.replace("/story/sent");
    } catch (e) {
      // Senza rete il browser dà un messaggio tecnico in inglese: si mostrano solo le frasi del server
      const reason = e instanceof UploadError ? e.message : "Non riusciamo a collegarci";
      setError(`${reason}. La registrazione è ancora qui: puoi riprovare.`);
      setUploadFailed(true);
      setPhase("upload-error");
    }
  }

  const active = phase === "recording" || phase === "paused" || phase === "confirm";

  if (phase === "checking" && error) return <LoadScreen testID="record" error={error} emergency />;

  return (
    <View style={styles.root} testID="record-screen">
      <TopBar progress={PROGRESS.story} testID="record-topbar" />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        onLayout={(e) => {
          view.current.height = e.nativeEvent.layout.height;
        }}
        onScroll={(e) => {
          view.current.top = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={32}
      >
        {/* Revisione grafica (dicembre 2026): l'albero cresce mentre la persona parla; niente conto alla
            rovescia, il limite dei 15 minuti compare solo negli ultimi 3 */}
        <View style={styles.timerWrap}>
          <SceneTree width={150} lights={false} growth={storyGrowth(elapsedS / RECORD_GROWN_S)} testID="record-tree" />
          <Text {...h1} style={styles.timerLabel}>{phase === "paused" || phase === "confirm" || (phase === "leave" && !uploadFailed) ? "In pausa" : phase === "recording" ? "Ti ascoltiamo" : "Il tuo racconto"}</Text>
          <Text style={styles.timer} testID="record-timer">
            {fmt(elapsedS)}
          </Text>
          <Text style={styles.elapsed} testID="record-elapsed">
            {remainingS <= 3 * 60 ? `Restano ${fmt(remainingS)}` : "Fino a 15 minuti, con calma. Puoi fare una pausa quando vuoi."}
          </Text>
        </View>

        {phase === "checking" ? null : phase === "permission" || phase === "blocked" ? (
          <View style={styles.permCard} testID="record-permission-card">
            <Feather name="mic" size={22} color={colors.brandPrimary} />
            <Text {...h2} style={styles.permTitle}>Serve il microfono</Text>
            <Text style={styles.permText}>
              {phase === "blocked"
                ? "L'accesso al microfono è stato negato. Puoi attivarlo nelle impostazioni del telefono, oppure scrivere il tuo racconto."
                : "Usiamo il microfono solo mentre registri il tuo racconto. L'audio viene cifrato e trascritto. Lo psicologo che scegli non ascolta la tua voce: legge la trascrizione, dopo che tu l'hai riletta. L'audio si cancella appena la confermi."}
            </Text>
            {phase === "blocked" ? (
              // Nel browser non esiste "apri impostazioni": la persona usa il lucchetto vicino all'indirizzo
              Platform.OS === "web" ? null : (
                <PrimaryButton testID="record-open-settings-button" label="Apri impostazioni" onPress={() => Linking.openSettings()} />
              )
            ) : (
              <PrimaryButton testID="record-allow-mic-button" label={askedOnce ? "Riprova" : "Consenti il microfono"} onPress={askPermission} />
            )}
            <PrimaryButton
              testID="record-switch-to-text-button"
              label="Preferisco scrivere"
              variant="ghost"
              onPress={() => router.replace("/story")}
            />
          </View>
        ) : (
          <>
            <RecordButton phase={phase} onStart={start} onPause={pause} onResume={resume} />
            <View
              onLayout={(e) => {
                const { y, height } = e.nativeEvent.layout;
                const grown = height > prompts.current.height;
                prompts.current = { y, height };
                if (grown && phase === "recording") showPrompts(); // uno spunto più lungo del precedente
              }}
            >
              <PromptTicker elapsedS={elapsedS} testID="record-prompts" />
            </View>
          </>
        )}

        {phase === "confirm" ? (
          <View style={styles.confirm} testID="record-confirm-panel">
            <Text {...h2} style={styles.confirmTitle}>Vuoi terminare il racconto?</Text>
            <Text style={styles.permText}>Poi non potrai aggiungere altro audio, ma potrai rileggere il testo e togliere quello che vuoi. Nessuno psicologo lo legge finché non lo scegli tu.</Text>
            <PrimaryButton testID="record-confirm-send-button" label="Termina il racconto" onPress={stopAndUpload} />
            <PrimaryButton testID="record-confirm-continue-button" label="Continua a raccontare" variant="ghost" onPress={resume} />
          </View>
        ) : null}

        {phase === "leave" ? (
          <View style={styles.confirm} testID="record-leave-panel" role="alert">
            <Text {...h2} style={styles.confirmTitle}>Vuoi uscire?</Text>
            <Text style={styles.permText}>
              Se esci adesso, la registrazione si perde. {uploadFailed ? "Puoi restare e riprovare l'invio." : "Puoi continuare, oppure terminare e tenere quello che hai già raccontato."}
            </Text>
            {uploadFailed ? (
              <PrimaryButton testID="record-leave-retry-button" label="Riprova l'invio" onPress={upload} />
            ) : (
              <>
                <PrimaryButton testID="record-leave-continue-button" label="Continua a raccontare" onPress={resume} />
                <PrimaryButton testID="record-leave-finish-button" label="Termina il racconto" variant="ghost" onPress={stopAndUpload} />
              </>
            )}
            <PrimaryButton testID="record-leave-button" label="Esci senza salvare" variant="ghost" onPress={leave} />
          </View>
        ) : null}

        {phase === "uploading" ? (
          <Text style={styles.status} testID="record-uploading">
            Stiamo salvando il racconto, cifrato…
          </Text>
        ) : null}
        <ErrorText testID="record-error" message={error} />
        {phase === "upload-error" && recorded.current ? (
          <PrimaryButton testID="record-retry-upload-button" label="Riprova l'invio" onPress={upload} />
        ) : null}
      </ScrollView>
      {active && phase !== "confirm" ? (
        <Footer emergencyID="record-emergency-112">
          <PrimaryButton testID="record-finish-button" label="Ho finito" variant="ghost" disabled={elapsedS < 1} onPress={askFinish} />
        </Footer>
      ) : (
        <Footer emergencyID="record-emergency-112" />
      )}
    </View>
  );
}

function RecordButton({
  phase,
  onStart,
  onPause,
  onResume,
}: {
  phase: Phase;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const pulse = useSharedValue(1);
  const recording = phase === "recording";

  useEffect(() => {
    pulse.value = recording ? withRepeat(withTiming(1.12, { duration: 900 }), -1, true) : withTiming(1);
  }, [recording, pulse]);

  const ring = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  const disabled = !["ready", "recording", "paused"].includes(phase);
  const label = recording ? "Pausa" : phase === "paused" ? "Riprendi" : phase === "confirm" || phase === "leave" ? "In pausa" : "Inizia a registrare";
  const icon = recording ? "pause" : "mic";

  return (
    <View style={styles.recWrap}>
      <Animated.View style={[styles.recRing, ring, recording && styles.recRingOn]} />
      <Pressable
        testID="record-main-button" accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        onPress={recording ? onPause : phase === "paused" ? onResume : onStart}
        style={({ pressed }) => [styles.recBtn, disabled && { opacity: 0.4 }, pressed && { transform: [{ scale: 0.95 }] }]}
      >
        <Feather name={icon} size={34} color={colors.onBrandPrimary} />
      </Pressable>
      <Text style={styles.recLabel} testID="record-main-label">
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing["2xl"], gap: spacing.xl },
  timerWrap: { alignItems: "center", gap: spacing.xs },
  timerLabel: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, letterSpacing: 1, textTransform: "uppercase" },
  timer: { fontFamily: fonts.text, fontSize: 44, fontWeight: "300", color: c.onSurface, fontVariant: ["tabular-nums"] },
  elapsed: { textAlign: "center", fontFamily: fonts.text, fontSize: fontSize.base, color: c.muted, fontVariant: ["tabular-nums"] },
  recWrap: { alignItems: "center", justifyContent: "center", height: 170, gap: spacing.md },
  recRing: { position: "absolute", top: 13, width: 112, height: 112, borderRadius: radius.pill, backgroundColor: c.brandTertiary },
  recRingOn: { backgroundColor: c.brandTertiary },
  recBtn: { width: 88, height: 88, borderRadius: radius.pill, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", marginTop: 12 },
  recLabel: { fontFamily: fonts.text, fontSize: fontSize.lg, color: c.onSurface, fontWeight: "600", marginTop: spacing.sm },
  permCard: {
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  permTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  permText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 21, color: c.muted },
  confirm: {
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.borderStrong,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  confirmTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  status: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.brandPrimary, textAlign: "center" },
}));

export default retryable(RecordStory);
