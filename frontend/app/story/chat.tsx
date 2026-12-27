// Step 10: la chat della persona con lo psicologo che ha accettato.
// Con il primo messaggio la persona condivide i suoi dati (decisione di Stefano).
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { Bubbles, CHAT_POLL_MS, ChatMessage, Composer } from "@/src/components/chat";
import { BookingLink, PersonBooking, personLine } from "@/src/components/booking";
import { ClinicalConsentStatus } from "@/src/components/clinical-consent";
import { EmergencyScreen } from "@/src/components/emergency";
import { usePanelTree } from "@/src/components/desktop";
import { JOURNEY } from "@/src/components/tree";
import { ErrorText, Footer, TopBar } from "@/src/components/ui";
import { ChangeOption, StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Chat = { psychologist_name: string; identity_shared: boolean; has_identity: boolean; messages: ChatMessage[] };

export default function PersonChat() {
  usePanelTree(JOURNEY.accepted, true);
  const styles = useStyles();
  const { colors } = useTheme();
  const [sid, setSid] = useState<string | null>(null);
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState("");
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [emergency, setEmergency] = useState(false);
  const [error, setError] = useState("");
  const [ccStatus, setCcStatus] = useState<ClinicalConsentStatus>("none");
  const [change, setChange] = useState<ChangeOption | null>(null);
  const [booking, setBooking] = useState<PersonBooking | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    const s = await api<StorySession | null>("/sessions/current", { auth: true });
    if (!s || s.match?.status !== "accepted") {
      router.replace("/story/match");
      return;
    }
    setSid(s.id);
    setChat(await api<Chat>(`/sessions/${s.id}/chat`, { auth: true }));
    setChange((await api<{ change: ChangeOption | null }>(`/sessions/${s.id}/match/change`, { auth: true })).change);
    setBooking(await api<PersonBooking>(`/sessions/${s.id}/booking`, { auth: true }));
    setCcStatus((await api<{ status: ClinicalConsentStatus }>(`/sessions/${s.id}/clinical-consent`, { auth: true })).status);
  }, []);

  // Si ricarica tornando qui (anche dopo "I miei dati") e ogni 10 secondi
  useFocusEffect(
    useCallback(() => {
      load().catch((e) => setError(e.message));
      const t = setInterval(() => load().catch(() => {}), CHAT_POLL_MS);
      return () => clearInterval(t);
    }, [load]),
  );

  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [chat?.messages.length]);

  async function send() {
    if (!sid || !chat) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ message: ChatMessage; risk: boolean }>(`/sessions/${sid}/chat`, {
        method: "POST",
        auth: true,
        body: { text, share_identity: !chat.identity_shared && share },
      });
      setText("");
      setChat({ ...chat, identity_shared: true, messages: [...chat.messages, r.message] });
      if (r.risk) setEmergency(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!chat) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="chat-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  const first = !chat.identity_shared;
  const bookingText = booking ? personLine(booking) : null;
  const needsIdentity = first && !chat.has_identity;
  return (
    <View style={styles.root} testID="chat-screen">
      <TopBar testID="chat-topbar" />
      <View style={styles.head}>
        <Text {...h1} style={styles.title}>{chat.psychologist_name}</Text>
        {bookingText ? (
          <BookingLink testID="chat-booking" text={bookingText} todo={booking?.status === "proposed"} onPress={() => router.push("/story/booking")} />
        ) : null}
        {ccStatus !== "none" ? (
          <Pressable testID="chat-cc-banner" onPress={() => router.push("/story/clinical-consent")} style={[styles.cc, ccStatus === "to_sign" && styles.ccTodo]}>
            <Feather name="file-text" size={18} color={colors.onSurface} />
            <Text style={styles.ccText}>
              {ccStatus === "to_sign"
                ? `${chat.psychologist_name} ti ha mandato il consenso informato: leggilo e firmalo`
                : "Consenso informato firmato: rileggilo o scarica la copia"}
            </Text>
            <Feather name="chevron-right" size={18} color={colors.brandPrimary} />
          </Pressable>
        ) : null}
        {change && change.reason !== "free" ? (
          <Pressable testID="chat-change-banner" accessibilityRole="button" onPress={() => router.replace("/story/match")} style={styles.cc}>
            <Feather name="info" size={18} color={colors.onSurface} />
            <Text style={styles.ccText}>
              {change.reason === "unavailable" ? "In questo momento non è disponibile." : change.reason === "cancelled" ? "L'incontro è stato disdetto." : "Non ti ha ancora risposto."} Se vuoi, puoi scegliere un altro
              psicologo.
            </Text>
            <Feather name="chevron-right" size={18} color={colors.brandPrimary} />
          </Pressable>
        ) : null}
      </View>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Bubbles messages={chat.messages} me="person" empty="Scrivi il primo messaggio per presentarti e mettervi d'accordo sul primo colloquio." />
        </ScrollView>
        <Footer emergencyID="chat-emergency-112" fullNote>
          <ErrorText testID="chat-error" message={error} />
          {needsIdentity ? (
            <View style={styles.box} testID="chat-identity-needed">
              <Text style={styles.boxText}>
                Prima del primo messaggio completa i tuoi dati: servono allo psicologo per prenderti in carico e per la fattura.
              </Text>
              <Pressable testID="chat-identity-link" onPress={() => router.push("/story/identity")} style={styles.boxLink}>
                <Text style={styles.boxLinkText}>Completa i miei dati</Text>
                <Feather name="chevron-right" size={18} color={colors.brandPrimary} />
              </Pressable>
            </View>
          ) : (
            <Composer value={text} onChange={setText} onSend={send} busy={busy} disabled={first && !share}>
              {first ? (
                <Pressable
                  testID="chat-share-checkbox"
                  accessibilityRole="checkbox"
                  aria-checked={share}
                  onPress={() => setShare((v) => !v)}
                  style={styles.share}
                >
                  <View style={[styles.check, share && styles.checkOn]}>
                    {share ? <Feather name="check" size={14} color={colors.onBrandPrimary} /> : null}
                  </View>
                  <Text style={styles.shareText}>
                    Condividi i miei dati con {chat.psychologist_name}.{" "}
                    <Text style={styles.shareLink} onPress={() => router.push("/story/identity")}>
                      Vedi o modifica
                    </Text>
                  </Text>
                </Pressable>
              ) : null}
            </Composer>
          )}
        </Footer>
      </KeyboardAvoidingView>
      <EmergencyScreen
        visible={emergency}
        onContinue={() => setEmergency(false)}
        continueLabel="Torna alla chat"
        note="Lo psicologo vedrà il tuo messaggio segnato come urgente, ma non legge la chat in ogni momento: se sei in pericolo chiama subito."
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  head: { paddingHorizontal: spacing.xl, gap: spacing.sm, paddingBottom: spacing.sm },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 32, color: c.onSurface },
  cc: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  ccTodo: { backgroundColor: c.brandTertiary, borderColor: c.brandTertiary },
  ccText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  content: { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, flexGrow: 1, justifyContent: "flex-end" },
  box: { padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, gap: spacing.sm },
  boxText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  boxLink: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 40 },
  boxLinkText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.brandPrimary },
  share: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  check: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: c.borderStrong,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.surfaceSecondary,
  },
  checkOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  shareText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  shareLink: { color: c.brandPrimary, textDecorationLine: "underline" },
}));
