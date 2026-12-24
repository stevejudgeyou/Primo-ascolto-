// Step 4: "Rileggi". La persona corregge parole o toglie parti prima di confermare.
// L'originale resta salvato sul server; le parti tolte non verranno mai mostrate allo psicologo.
import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { h1, h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { EmergencyScreen, SessionEmergency } from "@/src/components/emergency";
import { ErrorText, Footer, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { fmt, ReviewPart, StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function Review() {
  const styles = useStyles();
  const { colors } = useTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [parts, setParts] = useState<ReviewPart[] | null>(null);
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [tried, setTried] = useState(false); // ha toccato "Confermo" quando non si poteva ancora
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [analysis, setAnalysis] = useState<StorySession["analysis"]>(null);
  const [retrying, setRetrying] = useState(false);
  const [audioMode, setAudioMode] = useState(false);
  const [session, setSession] = useState<StorySession | null>(null);
  const [editRisk, setEditRisk] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const cur = await api<StorySession | null>("/sessions/current", { auth: true });
        if (!cur || cur.status !== "recorded") return router.replace("/");
        const s = await api<StorySession>(`/sessions/${cur.id}/review`, { method: "POST", auth: true });
        setSessionId(s.id);
        setSession(s);
        setAudioMode(s.mode === "audio");
        setParts(s.review!.parts);
        setConfirmedAt(s.review!.confirmed_at);
        setAnalysis(s.analysis);
      } catch (e: any) {
        setError(e.message);
      }
    })();
  }, []);

  // Step 5: dopo la conferma l'analisi gira sul server; ricontrolla finché non è pronta
  const analysisPending = !!confirmedAt && (!analysis || analysis.status === "pending");
  useEffect(() => {
    if (!analysisPending) return;
    const t = setInterval(() => {
      api<StorySession>("/sessions/current", { auth: true })
        .then((s) => {
          setSession(s);
          setAnalysis(s.analysis);
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [analysisPending]);

  async function retryAnalysis() {
    if (!sessionId) return;
    setRetrying(true);
    setError("");
    try {
      setAnalysis((await api<StorySession>(`/sessions/${sessionId}/analyze`, { method: "POST", auth: true })).analysis);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setRetrying(false);
    }
  }

  async function patch(idx: number, body: { text?: string; excluded?: boolean }) {
    if (!sessionId) return false;
    setBusy(idx);
    setError("");
    try {
      const { risk, ...updated } = await api<ReviewPart & { risk: boolean }>(`/sessions/${sessionId}/review/parts/${idx}`, { method: "PATCH", auth: true, body });
      setParts((ps) => ps!.map((p) => (p.idx === idx ? updated : p)));
      // Chiude solo la correzione appena salvata: se ne è aperta un'altra, il testo scritto lì resta
      setEditing((cur) => (cur === idx ? null : cur));
      if (risk) setEditRisk(true);
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  // Una correzione alla volta: aprendone un'altra, quella già scritta si salva da sola
  async function startEdit(p: ReviewPart) {
    const open = parts?.find((x) => x.idx === editing);
    if (open) {
      if (!draft.trim()) return setTried(true);
      if (draft !== open.text && !(await patch(open.idx, { text: draft }))) return;
    }
    setConfirm(false);
    setTried(false);
    setEditing(p.idx);
    setDraft(p.text);
  }

  async function doConfirm() {
    if (!sessionId || editing !== null) return;
    setConfirming(true);
    setError("");
    try {
      const s = await api<StorySession>(`/sessions/${sessionId}/review/confirm`, { method: "POST", auth: true });
      setConfirmedAt(s.review!.confirmed_at);
      setAnalysis(s.analysis);
      setConfirm(false);
      setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: true }), 50);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setConfirming(false);
    }
  }

  function closeEditRisk() {
    setEditRisk(false);
    if (sessionId)
      api(`/sessions/${sessionId}/emergency`, { method: "POST", auth: true, body: { choice: "continue", at_s: 0, moment: "review" } }).catch(() => {});
  }

  if (parts === null) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="review-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  const locked = !!confirmedAt;
  const kept = parts.filter((p) => !p.excluded).length;
  // Dopo la conferma il testo non si cambia più: prima va chiusa la correzione aperta
  const blocked =
    editing !== null
      ? "Hai una correzione aperta: tocca Salva o Annulla, poi conferma."
      : kept === 0
        ? "Hai tolto tutte le parti: rimettine almeno una."
        : "";

  return (
    <View style={styles.root} testID="review-screen">
      <SessionEmergency session={session} moment={confirmedAt ? "analysis" : "story"} />
      <EmergencyScreen visible={editRisk} onContinue={closeEditRisk} continueLabel="Ho capito, continua" />
      <TopBar progress={locked ? PROGRESS.reviewConfirmed : PROGRESS.review} testID="review-topbar" />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text {...h1} style={styles.title}>{locked ? "Racconto confermato" : "Rileggi il tuo racconto"}</Text>
        <Text style={styles.body}>
          {locked
            ? "Grazie. Ora l'intelligenza artificiale prepara una sintesi: serve a suggerirti i temi, e la leggerà anche lo psicologo che sceglierai."
            : "Puoi correggere le parole sbagliate e togliere le parti che non vuoi condividere. Lo psicologo vedrà solo le parti rimaste."}
        </Text>

        {locked ? (
          <View style={styles.analysis} testID="review-analysis">
            {analysisPending ? (
              <View style={styles.analysisRow} testID="review-analysis-pending">
                <ActivityIndicator color={colors.brandPrimary} />
                <Text style={styles.small}>Stiamo preparando la sintesi. Può volerci un minuto.</Text>
              </View>
            ) : analysis?.status === "error" ? (
              <View style={{ gap: spacing.md }} testID="review-analysis-error">
                <Text style={styles.small}>La sintesi non è riuscita. Il tuo racconto è al sicuro: puoi riprovare.</Text>
                <PrimaryButton testID="review-analysis-retry-button" label="Riprova" loading={retrying} onPress={retryAnalysis} />
              </View>
            ) : analysis?.status === "done" ? (
              <View style={{ gap: spacing.sm }} testID="review-analysis-done">
                <Text style={styles.analysisTitle}>Sintesi pronta</Text>
                <Text style={styles.small}>
                  {analysis.themes.length
                    ? `Dal tuo racconto emergono questi temi: ${analysis.themes.join(", ")}. Nel prossimo passo potrai confermarli o cambiarli.`
                    : "Nel prossimo passo potrai indicare i temi e le preferenze per lo psicologo."}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {parts.map((p) => {
          const isEditing = editing === p.idx;
          const changed = p.text !== p.original;
          return (
            <View key={p.idx} style={[styles.part, p.excluded && styles.partExcluded]} testID={`review-part-${p.idx}`}>
              <View style={styles.partHead}>
                {/* il minuto serve solo per l'audio: nel racconto scritto non significa nulla */}
                {audioMode ? <Text style={styles.partTime}>{fmt(p.start_s)}</Text> : null}
                {p.excluded ? <Text style={styles.tag}>Tolta</Text> : changed ? <Text style={styles.tag}>Corretta</Text> : null}
              </View>
              {isEditing ? (
                <TextInput
                  testID={`review-part-${p.idx}-input`}
                  aria-label="Correggi questa parte del racconto"
                  value={draft}
                  onChangeText={setDraft}
                  multiline
                  autoFocus
                  maxLength={2000}
                  style={styles.input}
                />
              ) : (
                <Text style={[styles.partText, p.excluded && styles.partTextExcluded]}>{p.text}</Text>
              )}
              {!locked ? (
                <View style={styles.actions}>
                  {isEditing ? (
                    <>
                      <SmallButton testID={`review-part-${p.idx}-save`} icon="check" label="Salva" disabled={!draft.trim() || busy === p.idx} onPress={() => patch(p.idx, { text: draft })} />
                      <SmallButton testID={`review-part-${p.idx}-cancel`} icon="x" label="Annulla" onPress={() => setEditing(null)} />
                    </>
                  ) : (
                    <>
                      {!p.excluded ? (
                        <SmallButton
                          testID={`review-part-${p.idx}-edit`}
                          icon="edit-2"
                          label="Correggi"
                          disabled={busy !== null}
                          onPress={() => startEdit(p)}
                        />
                      ) : null}
                      <SmallButton
                        testID={`review-part-${p.idx}-toggle`}
                        icon={p.excluded ? "rotate-ccw" : "trash-2"}
                        label={p.excluded ? "Rimetti" : "Togli"}
                        disabled={busy === p.idx}
                        onPress={() => patch(p.idx, { excluded: !p.excluded })}
                      />
                      {changed && !p.excluded ? (
                        <SmallButton testID={`review-part-${p.idx}-restore`} icon="corner-up-left" label="Testo originale" onPress={() => patch(p.idx, { text: p.original })} />
                      ) : null}
                    </>
                  )}
                </View>
              ) : null}
            </View>
          );
        })}

        <ErrorText testID="review-error" message={error} />
        {confirm && !blocked ? (
          <View style={styles.confirm} testID="review-confirm-panel">
            <Text {...h2} style={styles.confirmTitle}>Confermi il racconto?</Text>
            <Text style={styles.small}>
              Restano {kept} {kept === 1 ? "parte" : "parti"}. Dopo la conferma non potrai più modificarlo.
              {audioMode ? " La registrazione audio verrà cancellata: resta solo il testo." : ""}
            </Text>
            <PrimaryButton testID="review-confirm-send-button" label="Confermo" loading={confirming} onPress={doConfirm} />
            <PrimaryButton testID="review-confirm-back-button" label="Continua a rileggere" variant="ghost" onPress={() => setConfirm(false)} />
          </View>
        ) : null}
      </ScrollView>
      <Footer emergencyID="review-emergency-112">
        {locked && analysis && analysis.status !== "pending" ? (
          <PrimaryButton testID="review-next-button" label="Continua: temi e preferenze" onPress={() => router.push("/story/choices")} />
        ) : null}
        {!locked && (!confirm || blocked) ? (
          <>
            <ErrorText testID="review-blocked" message={tried ? blocked : ""} />
            <PrimaryButton
              testID="review-confirm-button"
              label="Confermo il racconto"
              onPress={() => {
                if (blocked) return setTried(true);
                setTried(false);
                setConfirm(true);
                setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
              }}
            />
          </>
        ) : null}
      </Footer>
    </View>
  );
}

function SmallButton({
  icon,
  label,
  onPress,
  disabled,
  testID,
}: {
  icon: "check" | "x" | "edit-2" | "trash-2" | "rotate-ccw" | "corner-up-left";
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" disabled={disabled} onPress={onPress} hitSlop={6} style={[styles.small_btn, disabled && { opacity: 0.4 }]}>
      <Feather name={icon} size={16} color={colors.onSurface} />
      <Text style={styles.smallBtnText}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  part: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  partExcluded: { backgroundColor: c.surfaceTertiary, borderStyle: "dashed" },
  partHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  partTime: {
    fontFamily: fonts.text,
    fontSize: fontSize.sm,
    color: c.onBrandTertiary,
    backgroundColor: c.brandTertiary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    overflow: "hidden",
    fontVariant: ["tabular-nums"],
  },
  tag: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  partText: { fontFamily: fonts.display, fontSize: fontSize.lg, lineHeight: 24, color: c.onSurface },
  partTextExcluded: { color: c.muted, textDecorationLine: "line-through" },
  input: {
    minHeight: 80,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: c.brandPrimary,
    padding: spacing.md,
    fontFamily: fonts.display,
    fontSize: fontSize.lg,
    lineHeight: 24,
    color: c.onSurface,
    textAlignVertical: "top",
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  small_btn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.borderStrong,
  },
  smallBtnText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.onSurface, fontWeight: "600" },
  analysis: { padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.brandTertiary },
  analysisRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  analysisTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onBrandTertiary },
  confirm: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  confirmTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
}));
