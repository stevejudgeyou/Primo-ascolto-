// Step 13: una richiesta di supervisione. Chi la riceve accetta o rifiuta; dopo l'accettazione c'è la chat.
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { Bubbles, CHAT_POLL_MS, ChatMessage, Composer } from "@/src/components/chat";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fmtDate } from "@/src/story";
import { STATUS_LABEL, SupRequest, handlePsyError } from "@/src/supervision";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Msg = { id: string; mine: boolean; text: string; created_at: string };
// La chat comune distingue "psy" (io) e "person" (l'altro): qui sono due colleghi
const toBubble = (m: Msg): ChatMessage => ({ id: m.id, sender: m.mine ? "psy" : "person", text: m.text, created_at: m.created_at, risk: false });

export default function SupervisionRequest() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const [req, setReq] = useState<SupRequest | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(
    () =>
      api<SupRequest>(`/psy/supervision/requests/${id}`, { auth: "psy" })
        .then(async (r) => {
          setReq(r);
          if (r.status === "accepted") {
            const c = await api<{ messages: Msg[] }>(`/psy/supervision/requests/${id}/chat`, { auth: "psy" });
            setMsgs(c.messages);
          }
        })
        .catch((e) => handlePsyError(e, setError)),
    [id],
  );

  useFocusEffect(
    useCallback(() => {
      load();
      const t = setInterval(load, CHAT_POLL_MS);
      return () => clearInterval(t);
    }, [load]),
  );

  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [msgs.length]);

  async function respond(action: "accept" | "decline") {
    setBusy(true);
    setError("");
    try {
      setReq(await api<SupRequest>(`/psy/supervision/requests/${id}/${action}`, { method: "POST", auth: "psy" }));
    } catch (e) {
      handlePsyError(e, setError);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    setBusy(true);
    setError("");
    try {
      const m = await api<Msg>(`/psy/supervision/requests/${id}/chat`, { method: "POST", auth: "psy", body: { text } });
      setText("");
      setMsgs((prev) => [...prev, m]);
    } catch (e) {
      handlePsyError(e, setError);
    } finally {
      setBusy(false);
    }
  }

  if (!req) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="sup-req-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  const asSupervisor = req.role === "supervisor";
  const accepted = req.status === "accepted";
  const head = (
    <View style={{ gap: spacing.sm }}>
      <Text style={styles.kicker}>{asSupervisor ? "TI CHIEDE UNA SUPERVISIONE" : "HAI CHIESTO UNA SUPERVISIONE"}</Text>
      <Text {...h1} style={styles.title}>{req.other_name}</Text>
      <View style={[styles.status, accepted && styles.statusOk]} testID={`sup-req-status-${req.status}`}>
        <Text style={styles.strong}>{STATUS_LABEL[req.status]}</Text>
        {req.status === "pending" ? (
          <Text style={styles.meta}>
            {asSupervisor ? "Rispondi" : "Risposta attesa"} entro {fmtDate(req.expires_at)}
          </Text>
        ) : null}
      </View>
      {req.reason ? (
        <View style={styles.reason} testID="sup-req-reason">
          <Text style={styles.label}>Motivo della richiesta · {req.mode === "online" ? "online" : "di persona"}</Text>
          <Text style={styles.body}>{req.reason}</Text>
        </View>
      ) : null}
      <Text style={styles.meta} testID="sup-req-fee">
        Tariffa {req.fee_eur} € + quota del servizio {req.platform_fee_eur} € (verrà applicata con i pagamenti in app).
      </Text>
    </View>
  );

  if (!accepted) {
    return (
      <View style={styles.root} testID="sup-req-screen">
        <TopBar testID="sup-req-topbar" />
        <ScrollView contentContainerStyle={styles.content}>
          {head}
          <ErrorText testID="sup-req-error" message={error} />
        </ScrollView>
        {asSupervisor && req.status === "pending" ? (
          <Footer>
            <PrimaryButton testID="sup-req-accept-button" label="Accetto" loading={busy} onPress={() => respond("accept")} />
            <PrimaryButton testID="sup-req-decline-button" label="Non posso" variant="ghost" disabled={busy} onPress={() => respond("decline")} />
          </Footer>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.root} testID="sup-req-screen">
      <TopBar testID="sup-req-topbar" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {head}
          <Text style={styles.hint}>Nella chat accordatevi su giorno e ora. Non scrivete dati che rendono riconoscibile il paziente.</Text>
          <Bubbles messages={msgs.map(toBubble)} me="psy" empty="Nessun messaggio. Scrivi per accordarvi sull'incontro." />
        </ScrollView>
        <Footer>
          <ErrorText testID="sup-req-error" message={error} />
          <Composer value={text} onChange={setText} onSend={send} busy={busy} />
        </Footer>
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  kicker: { fontFamily: fonts.text, fontSize: fontSize.sm, letterSpacing: 2, color: c.muted },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  status: { padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, gap: 2 },
  statusOk: { backgroundColor: c.brandTertiary },
  strong: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  label: { fontFamily: fonts.text, fontSize: fontSize.sm, fontWeight: "700", color: c.muted },
  reason: { padding: spacing.lg, gap: spacing.xs, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.borderStrong },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.onSurface },
  meta: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  hint: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 18, color: c.muted },
}));
