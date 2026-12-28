// Step 10: la chat dello psicologo con la persona che ha accettato.
// I dati della persona compaiono quando lei li condivide con il primo messaggio.
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { ApiError, api, clearOffline, setPsyToken } from "@/src/api";
import { Bubbles, CHAT_POLL_MS, ChatMessage, Composer } from "@/src/components/chat";
import { BookingLink, PsyBooking, psyLine } from "@/src/components/booking";
import { ClinicalConsent, formatDate, openPdf } from "@/src/components/clinical-consent";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { useWide } from "@/src/components/desktop";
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

/** A che punto è il consenso, in poche parole. */
function ccState(cc: ClinicalConsent) {
  if (cc.status === "to_sign") return "in attesa della firma";
  if (cc.status === "signed") return "firmato, da scaricare";
  if (cc.status === "discussed") return "firmato e illustrato";
  return cc.studio_complete ? "da inviare" : "servono i dati dello studio";
}

function PsyChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState("");
  const [showId, setShowId] = useState(false);
  const [showCc, setShowCc] = useState(useWide());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Consenso informato compilato dall'app
  const [cc, setCc] = useState<ClinicalConsent | null>(null);
  const [booking, setBooking] = useState<PsyBooking | null>(null);
  const [ccBusy, setCcBusy] = useState(false);
  const [ccError, setCcError] = useState("");
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(
    () =>
      api<Chat>(`/psy/requests/${id}/chat`, { auth: "psy" })
        .then(async (c) => {
          setChat(c);
          setError(clearOffline);
          setBooking(await api<PsyBooking>(`/psy/requests/${id}/booking`, { auth: "psy" }));
          setCc(await api<ClinicalConsent>(`/psy/requests/${id}/clinical-consent`, { auth: "psy" }));
        })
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

  async function ccAction(path: string, after?: (r: any) => void) {
    setCcBusy(true);
    setCcError("");
    try {
      const r = await api<any>(`/psy/requests/${id}/clinical-consent${path}`, { method: "POST", auth: "psy" });
      if (after) after(r);
      else setCc(await api<ClinicalConsent>(`/psy/requests/${id}/clinical-consent`, { auth: "psy" }));
    } catch (e: any) {
      setCcError(e.message);
    } finally {
      setCcBusy(false);
    }
  }

  if (!chat) {
    return <LoadScreen testID="psy-chat" error={error} />;
  }

  const idn = chat.identity;
  return (
    <View style={styles.root} testID="psy-chat-screen">
      <TopBar testID="psy-chat-topbar" />
      <View style={styles.head}>
        <Text {...h1} style={styles.title}>{idn ? `${idn.first_name} ${idn.last_name}` : chat.alias}</Text>
        <View style={styles.links}>
          <Pressable testID="psy-chat-story-link" accessibilityRole="link" onPress={() => router.push({ pathname: "/psy/request/[id]", params: { id } })} style={styles.idToggle}>
            <Feather name="book-open" size={16} color={colors.brandPrimary} />
            <Text style={styles.idToggleText}>Il racconto</Text>
          </Pressable>
          {idn ? (
            <Pressable testID="psy-chat-identity-toggle" accessibilityRole="button" aria-expanded={showId} onPress={() => setShowId((v) => !v)} style={styles.idToggle}>
              <Feather name="user" size={16} color={colors.brandPrimary} />
              <Text style={styles.idToggleText}>Dati della persona</Text>
              <Feather name={showId ? "chevron-up" : "chevron-down"} size={16} color={colors.brandPrimary} />
            </Pressable>
          ) : null}
        </View>
        {idn ? null : (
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
        {booking ? (
          <BookingLink
            testID="psy-chat-booking"
            text={psyLine(booking)}
            todo={booking.status === "none" || booking.status === "asked"}
            onPress={() => router.push({ pathname: "/psy/booking/[id]", params: { id } })}
          />
        ) : null}
        {cc && cc.identity_shared ? (
          <View style={styles.ccCard} testID="psy-cc-card">
            {/* Sul telefono si apre con un tocco: così resta spazio per i messaggi */}
            <Pressable testID="psy-cc-toggle" accessibilityRole="button" aria-expanded={showCc} onPress={() => setShowCc((v) => !v)} style={styles.ccHead}>
              <Feather name="file-text" size={16} color={colors.onSurface} />
              <Text style={styles.ccTitle}>Consenso: {ccState(cc)}</Text>
              <Feather name={showCc ? "chevron-up" : "chevron-down"} size={16} color={colors.brandPrimary} />
            </Pressable>
            {showCc ? (
              <>
                {cc.status === "none" && !cc.studio_complete ? (
                  <>
                    <Text style={styles.small}>Per compilarlo in automatico servono i dati del tuo studio (una volta sola).</Text>
                    <Pressable testID="psy-cc-studio-link" accessibilityRole="link" style={styles.tap} onPress={() => router.push("/psy/studio")}>
                      <Text style={styles.ccLink}>Completa i dati dello studio</Text>
                    </Pressable>
                  </>
                ) : null}
                {cc.status === "none" && cc.studio_complete ? (
                  <>
                    <Text style={styles.small}>L&apos;app lo compila con i tuoi dati e quelli della persona: lei lo legge e, se è d&apos;accordo, lo firma.</Text>
                    <Pressable testID="psy-cc-send" accessibilityRole="button" style={styles.tap} disabled={ccBusy} onPress={() => ccAction("")}>
                      <Text style={styles.ccLink}>{ccBusy ? "Invio..." : "Invia il consenso da firmare"}</Text>
                    </Pressable>
                  </>
                ) : null}
                {cc.status === "to_sign" ? (
                  <>
                    <Text style={styles.small} testID="psy-cc-waiting">
                      Inviato il {formatDate(cc.prepared_at)}. In attesa della firma.
                    </Text>
                    <Pressable testID="psy-cc-resend" accessibilityRole="button" style={styles.tap} disabled={ccBusy} onPress={() => ccAction("")}>
                      <Text style={styles.ccLink}>Invia di nuovo con i dati dello studio aggiornati</Text>
                    </Pressable>
                  </>
                ) : null}
                {cc.status === "signed" || cc.status === "discussed" ? (
                  <>
                    <Text style={styles.small} testID="psy-cc-signed">
                      Firmato il {formatDate(cc.signed_at)}
                      {cc.sts_opposition ? " (si oppone all'invio al Sistema Tessera Sanitaria)" : ""}.
                      {cc.status === "discussed" ? ` Illustrato al colloquio il ${formatDate(cc.discussed_at)}.` : ""}
                    </Text>
                    <Text style={styles.small}>Scaricalo appena firmato: i documenti clinici li conservi tu, per 5 anni.</Text>
                    <Pressable testID="psy-cc-pdf" accessibilityRole="button" style={styles.tap} disabled={ccBusy} onPress={() => ccAction("/pdf-link", (r) => openPdf(r.path))}>
                      <Text style={styles.ccLink}>Scarica il PDF per la tua documentazione</Text>
                    </Pressable>
                    {cc.status === "signed" ? (
                      <Pressable testID="psy-cc-discussed" accessibilityRole="button" style={styles.tap} disabled={ccBusy} onPress={() => ccAction("/discussed")}>
                        <Text style={styles.ccLink}>Confermo di averlo illustrato al primo colloquio</Text>
                      </Pressable>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}
            <ErrorText testID="psy-cc-error" message={ccError} />
          </View>
        ) : null}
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
  head: { paddingHorizontal: spacing.xl, gap: spacing.sm, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.border },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 32, color: c.onSurface },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  idToggle: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  links: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg },
  tap: { minHeight: 44, justifyContent: "center" },
  idToggleText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
  idCard: { padding: spacing.md, borderRadius: radius.md, backgroundColor: c.brandTertiary, gap: 4 },
  idLine: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onBrandTertiary },
  ccCard: { paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, gap: spacing.xs },
  ccHead: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  ccTitle: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onSurface },
  ccLink: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
  content: { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, flexGrow: 1, justifyContent: "flex-end" },
}));

export default retryable(PsyChat);
