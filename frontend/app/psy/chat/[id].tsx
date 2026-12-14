// Step 10: la chat dello psicologo con la persona che ha accettato.
// I dati della persona compaiono quando lei li condivide con il primo messaggio.
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { ApiError, api, setPsyToken } from "@/src/api";
import { Bubbles, CHAT_POLL_MS, ChatMessage, Composer } from "@/src/components/chat";
import { ErrorText, Footer, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Identity = {
  first_name: string;
  last_name: string;
  tax_code: string;
  street: string;
  postal_code: string;
  city: string;
  province: string;
  email: string;
  phone: string;
};
type Chat = { alias: string; identity: Identity | null; messages: ChatMessage[] };

export default function PsyChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState("");
  const [showId, setShowId] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(
    () =>
      api<Chat>(`/psy/requests/${id}/chat`, { auth: "psy" })
        .then(setChat)
        .catch(async (e: any) => {
          if (e instanceof ApiError && e.status === 401) {
            await setPsyToken(null);
            return router.replace("/psy/login");
          }
          setError(e.message);
        }),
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
  }, [chat?.messages.length]);

  async function send() {
    if (!chat) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ message: ChatMessage }>(`/psy/requests/${id}/chat`, { method: "POST", auth: "psy", body: { text } });
      setText("");
      setChat({ ...chat, messages: [...chat.messages, r.message] });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!chat) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="psy-chat-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  const idn = chat.identity;
  return (
    <View style={styles.root} testID="psy-chat-screen">
      <TopBar testID="psy-chat-topbar" />
      <View style={styles.head}>
        <Text style={styles.title}>{idn ? `${idn.first_name} ${idn.last_name}` : chat.alias}</Text>
        {idn ? (
          <Pressable testID="psy-chat-identity-toggle" onPress={() => setShowId((v) => !v)} style={styles.idToggle}>
            <Feather name="user" size={16} color={colors.brandPrimary} />
            <Text style={styles.idToggleText}>{showId ? "Nascondi i dati" : "Dati della persona"}</Text>
            <Feather name={showId ? "chevron-up" : "chevron-down"} size={16} color={colors.brandPrimary} />
          </Pressable>
        ) : (
          <Text style={styles.small} testID="psy-chat-identity-pending">
            La persona condividerà nome, cognome e dati per la fattura con il suo primo messaggio.
          </Text>
        )}
        {idn && showId ? (
          <View style={styles.idCard} testID="psy-chat-identity">
            <Text style={styles.idLine}>Codice fiscale: {idn.tax_code}</Text>
            <Text style={styles.idLine}>
              Residenza: {idn.street}, {idn.postal_code} {idn.city} ({idn.province})
            </Text>
            <Text style={styles.idLine}>Email: {idn.email}</Text>
            <Text style={styles.idLine}>Telefono: {idn.phone}</Text>
          </View>
        ) : null}
        <Pressable testID="psy-chat-story-link" onPress={() => router.push({ pathname: "/psy/request/[id]", params: { id } })}>
          <Text style={styles.link}>Rileggi il racconto e la sintesi</Text>
        </Pressable>
      </View>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Bubbles messages={chat.messages} me="psy" empty="Nessun messaggio. Puoi scrivere tu per primo." />
        </ScrollView>
        <Footer>
          <ErrorText testID="psy-chat-error" message={error} />
          <Composer value={text} onChange={setText} onSend={send} busy={busy} />
        </Footer>
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  head: { paddingHorizontal: spacing.xl, gap: spacing.sm, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.border },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 32, color: c.onSurface },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  idToggle: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, alignSelf: "flex-start" },
  idToggleText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
  idCard: { padding: spacing.md, borderRadius: radius.md, backgroundColor: c.brandTertiary, gap: 4 },
  idLine: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onBrandTertiary },
  link: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.muted, textDecorationLine: "underline" },
  content: { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, flexGrow: 1, justifyContent: "flex-end" },
}));
