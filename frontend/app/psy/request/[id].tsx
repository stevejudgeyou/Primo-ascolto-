// Step 9: lo psicologo legge il racconto riletto e la sintesi dell'IA, poi accetta o rifiuta.
import Feather from "@react-native-vector-icons/feather";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1, h2 } from "@/src/a11y";
import { ApiError, api, setPsyToken } from "@/src/api";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { useWide } from "@/src/components/desktop";
import { SAFETY_ANSWERS, SAFETY_QUESTION } from "@/src/components/emergency";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fmt, fmtDate } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Cited = { text: string; part: number | null; start_s: number | null; quote: string; found: boolean };
type Detail = {
  id: string;
  alias: string;
  status: "pending" | "accepted";
  priority: boolean;
  expires_at: string;
  themes: string[];
  mode: string | null;
  city: string | null;
  max_budget_eur: number | null;
  gender_preference: string | null;
  hours: string[];
  mode_story: "audio" | "text";
  story: { idx: number; start_s: number; text: string }[];
  analysis: {
    summary: Cited[];
    themes: Cited[];
    about_psychologist: Cited[];
    questions: Cited[];
    risk_level: "nessuno" | "da verificare" | "alto";
    risk_notes: Cited[];
    citations_not_found: number;
  } | null;
  risk: { keywords: string[]; emergency_screen: { choice: "continue" | "stop"; at_s: number; moment: "story" | "review" | "analysis" | "question" }[]; safety_answer: "no" | "yes" | "skip" | null };
};

export default function PsyRequestDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useScreenStyles();
  const own = useStyles();
  const wide = useWide();
  const { colors } = useTheme();
  const [d, setD] = useState<Detail | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<Detail>(`/psy/requests/${id}`, { auth: "psy" })
        .then(setD)
        .catch(async (e: any) => {
          if (e instanceof ApiError && e.status === 401) {
            await setPsyToken(null);
            return router.replace("/psy/login");
          }
          setError(e.message);
        }),
    [id],
  );

  useEffect(() => {
    load();
  }, [load]);

  async function respond(action: "accept" | "decline") {
    setBusy(true);
    setError("");
    try {
      await api(`/psy/requests/${id}/${action}`, {
        method: "POST",
        auth: "psy",
        body: action === "decline" ? { reason: reason.trim() || null } : undefined,
      });
      if (action === "accept") {
        setDone("");
        await load();
      } else {
        setDone("Hai rifiutato la richiesta. La persona potrà scegliere un'altra opzione.");
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <View style={styles.root} testID="psy-request-done">
        <TopBar testID="psy-request-topbar" />
        <View style={styles.content}>
          <Text {...h1} style={styles.title}>Fatto.</Text>
          <Text style={styles.body}>{done}</Text>
        </View>
        <Footer>
          <PrimaryButton testID="psy-request-back-button" label="Torna alle richieste" onPress={() => (router.canGoBack() ? router.back() : router.replace("/psy/requests"))} />
        </Footer>
      </View>
    );
  }

  if (!d) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="psy-request-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  const a = d.analysis;
  const emergency = d.risk.emergency_screen;
  // Le stesse parti, in un'unica colonna sul telefono e in due su computer (il racconto a sinistra, il resto accanto)
  const priority = (
    <>
        {d.priority ? (
          <View style={own.alert} testID="psy-request-priority">
            <Feather name="alert-triangle" size={20} color={colors.onError} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={own.alertTitle}>Priorità</Text>
              {d.risk.safety_answer === "yes" ? <Text style={own.alertText}>Ha risposto &quot;Sì&quot; alla domanda sulla sicurezza.</Text> : null}
              {d.risk.keywords.length ? (
                <Text style={own.alertText}>Nel racconto ci sono parole legate a: {d.risk.keywords.join(", ")}.</Text>
              ) : null}
              {emergency.map((e, i) => (
                <Text key={i} style={own.alertText}>
                  {e.moment === "review" ? "Mentre rileggeva" : e.moment === "analysis" ? "Dopo la sintesi" : e.moment === "question" ? "Dopo la domanda sulla sicurezza" : `Al minuto ${fmt(e.at_s)}`} è comparsa
                  la schermata con i numeri di emergenza. La persona ha scelto di {e.choice === "continue" ? "continuare" : "interrompere il racconto"}.
                </Text>
              ))}
              {a && a.risk_level !== "nessuno" ? <Text style={own.alertText}>Rischio indicato dall&apos;IA: {a.risk_level}.</Text> : null}
              {a?.risk_notes.map((n, i) => <CitedLine key={i} c={n} time={d.mode_story === "audio"} light />)}
            </View>
          </View>
        ) : null}
    </>
  );
  const side = (
    <>
        {d.risk.safety_answer ? (
          <Section title="La domanda sulla sicurezza">
            <Text style={own.note}>{SAFETY_QUESTION}</Text>
            <Text style={own.sub} testID="psy-request-safety">
              Ha risposto: {SAFETY_ANSWERS[d.risk.safety_answer]}
            </Text>
            <Text style={own.note}>La facciamo a tutti dopo il racconto. Anche un &quot;No&quot; non esclude un rischio.</Text>
          </Section>
        ) : null}
        <Section title="Cosa cerca">
          <Line label="Temi" value={d.themes.join(", ")} />
          <Line label="Incontri" value={d.mode === "di persona" ? `Di persona a ${d.city}` : d.mode === "online" ? "Online" : "Indifferente"} />
          {d.hours.length ? <Line label="Quando può" value={d.hours.join(", ")} /> : null}
          <Line label="Budget a seduta" value={d.max_budget_eur != null ? `fino a ${d.max_budget_eur} €` : "non indicato"} />
          {d.gender_preference && d.gender_preference !== "indifferente" ? (
            <Line label="Preferenza" value={d.gender_preference === "donna" ? "una psicologa" : "uno psicologo"} />
          ) : null}
        </Section>
        {a ? (
          <Section title="Sintesi dell'IA">
            <Text style={own.note}>
              Generata dall&apos;IA: non è una diagnosi. Ogni punto indica il passaggio del racconto da cui viene: verificalo sempre.
            </Text>
            {a.summary.map((c, i) => (
              <CitedLine key={i} c={c} time={d.mode_story === "audio"} />
            ))}
            {a.about_psychologist.length ? <Text style={own.sub}>Cosa chiede allo psicologo</Text> : null}
            {a.about_psychologist.map((c, i) => (
              <CitedLine key={i} c={c} time={d.mode_story === "audio"} />
            ))}
            {a.questions.length ? <Text style={own.sub}>Domande che potresti fare</Text> : null}
            {a.questions.map((c, i) => (
              <CitedLine key={i} c={c} time={d.mode_story === "audio"} />
            ))}
            {a.citations_not_found ? (
              <Text style={own.note}>{a.citations_not_found} citazioni dell&apos;IA non si trovano nel racconto e sono state segnate.</Text>
            ) : null}
          </Section>
        ) : (
          <Section title="Sintesi dell'IA">
            <Text style={own.note}>La sintesi non è disponibile: leggi direttamente il racconto.</Text>
          </Section>
        )}
    </>
  );
  const story = (
    <>
        <Section title={d.mode_story === "audio" ? "Trascrizione dell'audio" : "Il racconto"}>
          <Text style={own.note}>
            {d.mode_story === "audio"
              ? "Le parole dette a voce, trascritte in automatico. La persona le ha rilette e può aver corretto o tolto delle parti. L'audio è stato cancellato."
              : "Come la persona l'ha riletto: le parti che ha tolto non sono incluse."}
          </Text>
          {d.story.map((p) => (
            <View key={p.idx} style={own.part} testID={`psy-story-part-${p.idx}`}>
              {d.mode_story === "audio" ? <Text style={own.time}>{fmt(p.start_s)}</Text> : null}
              <Text style={own.partText}>{p.text}</Text>
            </View>
          ))}
        </Section>
    </>
  );
  const declineReason = (
    <>
        {declining ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={own.sub}>Vuoi dirci il motivo? (facoltativo, non lo vedrà la persona)</Text>
            <TextInput
              testID="psy-decline-reason-input"
              aria-label="Motivo del rifiuto, facoltativo. Non lo vedrà la persona"
              value={reason}
              onChangeText={setReason}
              maxLength={300}
              multiline
              style={own.input}
            />
          </View>
        ) : null}
      <ErrorText testID="psy-request-error" message={error} />
    </>
  );
  const actions =
    d.status !== "pending" ? (
      <>
        <PrimaryButton testID="psy-open-booking-button" label="Il primo incontro" onPress={() => router.push({ pathname: "/psy/booking/[id]", params: { id: d.id } })} />
        <PrimaryButton testID="psy-open-chat-button" label="Apri la chat" variant="ghost" onPress={() => router.push({ pathname: "/psy/chat/[id]", params: { id: d.id } })} />
      </>
    ) : declining ? (
      <>
        <PrimaryButton testID="psy-decline-confirm-button" label="Conferma il rifiuto" loading={busy} onPress={() => respond("decline")} />
        <PrimaryButton testID="psy-decline-cancel-button" label="Torna indietro" variant="ghost" onPress={() => setDeclining(false)} />
      </>
    ) : (
      <>
        <PrimaryButton testID="psy-accept-button" label="Accetto la richiesta" loading={busy} onPress={() => respond("accept")} />
        <PrimaryButton testID="psy-decline-button" label="Non posso seguirla" variant="ghost" onPress={() => setDeclining(true)} />
      </>
    );
  const head = (
    <View style={{ gap: spacing.md, flexShrink: 1 }}>
      <Text style={styles.kicker}>{d.status === "pending" ? "RICHIESTA IN ATTESA" : "RICHIESTA ACCETTATA"}</Text>
      <Text {...h1} style={styles.title}>{d.alias}</Text>
      {d.status === "pending" ? <Text style={styles.body}>Rispondi entro {fmtDate(d.expires_at)}.</Text> : null}
    </View>
  );

  return (
    <View style={styles.root} testID="psy-request-screen">
      <TopBar testID="psy-request-topbar" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={120}>
        {wide ? (
          <>
            <View style={own.wideHead}>
              {head}
              <View style={own.wideActions}>{actions}</View>
            </View>
            {declineReason}
            {priority}
            <View style={own.columns}>
              <View style={own.main}>{story}</View>
              <View style={own.side}>{side}</View>
            </View>
          </>
        ) : (
          <>
            {head}
            {priority}
            {side}
            {story}
            {declineReason}
          </>
        )}
      </KeyboardAwareScrollView>
      {wide ? null : (
        <Footer>
          {d.status === "pending" ? null : (
            <Text style={own.accepted} testID="psy-request-accepted">
              Hai accettato questa richiesta.
            </Text>
          )}
          {actions}
        </Footer>
      )}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const own = useStyles();
  return (
    <View style={own.section}>
      <Text {...h2} style={own.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  const own = useStyles();
  return (
    <Text style={own.line}>
      <Text style={own.lineLabel}>{label}: </Text>
      {value}
    </Text>
  );
}

/** `time`: il minuto ha senso solo se il racconto è a voce. */
function CitedLine({ c, time, light }: { c: Cited; time: boolean; light?: boolean }) {
  const own = useStyles();
  return (
    <View style={{ gap: 2 }}>
      <Text style={[own.line, light && own.alertText]}>• {c.text}</Text>
      {c.quote ? (
        <Text style={[own.quote, light && own.alertText]}>
          {c.found ? "" : "⚠ citazione non trovata: "}«{c.quote}»{time && c.start_s != null ? ` · ${fmt(c.start_s)}` : ""}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wideHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.xl },
  wideActions: { flexDirection: "row-reverse", gap: spacing.md },
  columns: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xl },
  main: { flex: 1 },
  side: { width: 380, gap: spacing.md },
  alert: { flexDirection: "row", gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.error },
  alertTitle: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onError },
  alertText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onError },
  section: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  sectionTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  sub: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onSurface, marginTop: spacing.xs },
  note: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 18, color: c.muted },
  line: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 21, color: c.onSurface },
  lineLabel: { fontWeight: "700" },
  quote: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 18, color: c.muted, fontStyle: "italic", paddingLeft: spacing.md },
  part: { flexDirection: "row", gap: spacing.md },
  time: { width: 44, fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, paddingTop: 2 },
  partText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.onSurface },
  input: {
    minHeight: 80,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    padding: spacing.md,
    fontFamily: fonts.text,
    fontSize: fontSize.base,
    color: c.onSurface,
    textAlignVertical: "top",
  },
  accepted: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "600", color: c.brandPrimary, textAlign: "center", paddingVertical: spacing.md },
}));
