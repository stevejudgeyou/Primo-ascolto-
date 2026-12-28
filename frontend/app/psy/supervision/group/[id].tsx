// Step 13: un gruppo di supervisione. Iscrizione, uscita, annullamento e chat di gruppo.
import Feather from "@react-native-vector-icons/feather";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { h1, h2 } from "@/src/a11y";
import { api, clearOffline } from "@/src/api";
import { Bubbles, CHAT_POLL_MS, ChatMessage, Composer } from "@/src/components/chat";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fmtDate } from "@/src/story";
import { Group, handlePsyError } from "@/src/supervision";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Msg = { id: string; mine: boolean; author: string; text: string; created_at: string };
const toBubble = (m: Msg): ChatMessage => ({
  id: m.id,
  sender: m.mine ? "psy" : "person",
  author: m.author,
  text: m.text,
  created_at: m.created_at,
  risk: false,
});

function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const [g, setG] = useState<Group | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [noData, setNoData] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(
    () =>
      api<Group>(`/psy/supervision/groups/${id}`, { auth: "psy" })
        .then(async (d) => {
          setG(d);
          setError(clearOffline);
          if (d.role) setMsgs((await api<{ messages: Msg[] }>(`/psy/supervision/groups/${id}/chat`, { auth: "psy" })).messages);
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

  async function action(path: "join" | "leave" | "cancel") {
    setBusy(true);
    setError("");
    try {
      const d = await api<Group>(`/psy/supervision/groups/${id}/${path}`, {
        method: "POST",
        auth: "psy",
        body: path === "join" ? { no_patient_data: noData } : undefined,
      });
      setG(d);
      setConfirmCancel(false);
      if (d.role) await load();
      else setMsgs([]);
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
      const m = await api<Msg>(`/psy/supervision/groups/${id}/chat`, { method: "POST", auth: "psy", body: { text } });
      setText("");
      setMsgs((prev) => [...prev, m]);
    } catch (e) {
      handlePsyError(e, setError);
    } finally {
      setBusy(false);
    }
  }

  if (!g) {
    return <LoadScreen testID="sup-group" error={error} />;
  }

  const cancelled = g.status === "cancelled";
  const started = new Date(g.starts_at) <= new Date();
  const head = (
    <View style={{ gap: spacing.sm }}>
      <Text style={styles.kicker}>SUPERVISIONE DI GRUPPO</Text>
      <Text {...h1} style={styles.title}>{g.title}</Text>
      {cancelled ? (
        <View style={[styles.state, styles.stateOff]} testID="sup-group-cancelled">
          <Text style={styles.strong}>Gruppo annullato</Text>
        </View>
      ) : null}
      <View style={styles.card}>
        <Text style={styles.meta}>
          <Text style={styles.strong}>{fmtDate(g.starts_at)}</Text> · {g.duration_min} minuti
        </Text>
        <Text style={styles.meta}>{g.mode === "online" ? "Online" : `Di persona a ${g.city}`}</Text>
        <Text style={styles.meta}>Conduce {g.supervisor_name}</Text>
        <Text style={styles.meta}>{g.themes.join(", ")}</Text>
        {g.description ? <Text style={styles.body}>{g.description}</Text> : null}
        <Text style={styles.meta} testID="sup-group-fee">
          {g.fee_eur} € a partecipante + quota del servizio {g.platform_fee_eur} € (verrà applicata con i pagamenti in app)
        </Text>
        <Text style={styles.meta}>
          {g.spots_left} {g.spots_left === 1 ? "posto libero" : "posti liberi"} su {g.max_participants}
        </Text>
        {g.participants ? (
          <Text style={styles.meta} testID="sup-group-participants">
            Iscritti: {g.participants.length ? g.participants.join(", ") : "ancora nessuno"}
          </Text>
        ) : null}
      </View>
    </View>
  );

  // Non iscritto: può iscriversi
  if (!g.role) {
    const canJoin = !cancelled && !started && g.spots_left > 0;
    return (
      <View style={styles.root} testID="sup-group-screen">
        <TopBar testID="sup-group-topbar" />
        <ScrollView contentContainerStyle={styles.content}>
          {head}
          {canJoin ? (
            <Pressable
              testID="sup-group-nodata-checkbox"
              accessibilityRole="checkbox"
              aria-checked={noData}
              onPress={() => {
                setNoData((v) => !v);
                setError("");
              }}
              style={styles.check}
            >
              <View style={[styles.box, noData && styles.boxOn]}>{noData ? <Feather name="check" size={16} color={colors.onBrandPrimary} /> : null}</View>
              <Text style={[styles.meta, { flex: 1, color: colors.onSurface }]}>
                Nel gruppo non condividerò dati che rendono riconoscibili i miei pazienti.
              </Text>
            </Pressable>
          ) : null}
          <ErrorText testID="sup-group-error" message={error} />
        </ScrollView>
        {canJoin ? (
          <Footer>
            <PrimaryButton testID="sup-group-join-button" label="Mi iscrivo" loading={busy} onPress={() => (noData ? action("join") : setError("Per iscriverti conferma qui sopra che non condividerai dati dei pazienti."))} />
          </Footer>
        ) : null}
      </View>
    );
  }

  // Iscritto o conduttore: chat di gruppo
  return (
    <View style={styles.root} testID="sup-group-screen">
      <TopBar testID="sup-group-topbar" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {head}
          {!cancelled && !started ? (
            g.role === "leader" ? (
              confirmCancel ? (
                <View style={{ gap: spacing.sm }}>
                  <Text style={styles.meta}>Vuoi davvero annullare il gruppo? Gli iscritti lo vedranno annullato.</Text>
                  <PrimaryButton testID="sup-group-cancel-confirm" label="Sì, annulla il gruppo" loading={busy} onPress={() => action("cancel")} />
                  <PrimaryButton testID="sup-group-cancel-back" label="No" variant="ghost" onPress={() => setConfirmCancel(false)} />
                </View>
              ) : (
                <Pressable testID="sup-group-cancel-button" accessibilityRole="button" onPress={() => setConfirmCancel(true)} style={styles.link}>
                  <Text style={styles.linkText}>Annulla il gruppo</Text>
                </Pressable>
              )
            ) : (
              <Pressable testID="sup-group-leave-button" accessibilityRole="button" onPress={() => action("leave")} style={styles.link}>
                <Text style={styles.linkText}>Non partecipo più</Text>
              </Pressable>
            )
          ) : null}
          <Text {...h2} style={styles.sectionTitle}>Chat del gruppo</Text>
          <Bubbles messages={msgs.map(toBubble)} me="psy" empty="Nessun messaggio. Qui potete scambiarvi il link o i dettagli dell'incontro." />
        </ScrollView>
        {!cancelled ? (
          <Footer>
            <ErrorText testID="sup-group-error" message={error} />
            <Composer value={text} onChange={setText} onSend={send} busy={busy} />
          </Footer>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  kicker: { fontFamily: fonts.text, fontSize: fontSize.sm, letterSpacing: 2, color: c.muted },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  sectionTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  card: { padding: spacing.lg, gap: 6, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.borderStrong },
  state: { padding: spacing.md, borderRadius: radius.md },
  stateOff: { backgroundColor: c.surfaceTertiary },
  strong: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 22, color: c.onSurface },
  meta: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  check: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: c.borderControl, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  link: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  linkText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.muted, textDecorationLine: "underline" },
}));

export default retryable(GroupScreen);
