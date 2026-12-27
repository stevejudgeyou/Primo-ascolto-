// Il primo incontro, dalla parte della persona: sceglie un orario tra quelli proposti, lo sposta o lo disdice.
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { h1, h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { MeetingCard, MeetingDetails, modeLabel, PersonBooking } from "@/src/components/booking";
import { usePanelTree } from "@/src/components/desktop";
import { JOURNEY } from "@/src/components/tree";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Asking = "move" | "cancel" | "ask" | null;

export default function PersonBookingScreen() {
  usePanelTree(JOURNEY.accepted, true);
  const styles = useStyles();
  const { colors } = useTheme();
  const [sid, setSid] = useState<string | null>(null);
  const [b, setB] = useState<PersonBooking | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [share, setShare] = useState(false);
  const [asking, setAsking] = useState<Asking>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const s = await api<StorySession | null>("/sessions/current", { auth: true });
    if (!s || s.match?.status !== "accepted") {
      router.replace("/story/match");
      return;
    }
    setSid(s.id);
    setB(await api<PersonBooking>(`/sessions/${s.id}/booking`, { auth: true }));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch((e) => setError(e.message));
    }, [load]),
  );

  async function act(action: "choose" | "ask" | "cancel", body: object = {}) {
    if (!b) return;
    setBusy(true);
    setError("");
    try {
      setB(await api<PersonBooking>(`/sessions/${sid}/booking/${action}`, { method: "POST", auth: true, body: { rev: b.rev, ...body } }));
      setPicked(null);
      setAsking(null);
    } catch (e: any) {
      setError(e.message);
      setPicked(null);
      setAsking(null);
      await load().catch(() => {}); // qualcosa è cambiato: si rivede la situazione vera
    } finally {
      setBusy(false);
    }
  }

  function confirm() {
    if (!b) return;
    if (!picked) return setError("Scegli prima un orario.");
    if (!b.identity_shared && !b.has_identity) return setError("Prima completa i tuoi dati.");
    if (!b.identity_shared && !share) return setError("Per fissare l'incontro serve il tuo sì a condividere i dati.");
    act("choose", { slot_id: picked, share_identity: !b.identity_shared && share });
  }

  if (!b) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="booking-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  const name = b.psychologist_name;
  const slots = b.slots ?? [];
  const usable = b.psychologist_available;
  const choosing = usable && (b.status === "proposed" || (b.status === "booked" && asking === "move")) && slots.length > 0;
  const chat = <PrimaryButton testID="booking-chat-button" label="Apri la chat" variant="ghost" onPress={() => router.push("/story/chat")} />;

  // La conferma sta nella pagina della richiesta, che spiega che cosa succede a racconto e chat
  const other = b.free_to_change || b.status === "past" ? (
    <PrimaryButton testID="booking-change-psy-button" label="Scegli un altro psicologo" variant={b.status === "cancelled" ? "ghost" : "link"} onPress={() => router.dismissTo("/story/match")} />
  ) : null;

  const title = {
    none: "Il primo incontro",
    proposed: b.previous_label ? "Scegli un nuovo orario" : "Scegli quando vedervi",
    booked: asking === "move" ? "Sposta l'incontro" : "Il tuo incontro",
    asked: "Hai chiesto altri orari",
    cancelled: b.previous_label ? "Incontro disdetto" : "Orari ritirati",
    past: "Il vostro incontro",
  }[b.status];

  return (
    <View style={styles.root} testID={`booking-${b.status}`}>
      <TopBar testID="booking-topbar" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text {...h1} style={styles.title}>{title}</Text>

        {!usable ? (
          <Notice testID="booking-unavailable">
            In questo momento {name} non è disponibile su AscoltaMente{b.status === "booked" ? ": l'incontro potrebbe non esserci" : ""}. Puoi
            scegliere un altro psicologo dalla pagina della tua richiesta.
          </Notice>
        ) : null}

        {b.status === "none" ? (
          <Text style={styles.body}>{name} ti proporrà qui alcuni orari. Se hai già delle preferenze, puoi scriverle in chat.</Text>
        ) : null}
        {b.status === "proposed" && b.previous_label ? (
          <Notice testID="booking-moved">{name} ha dovuto spostare l&apos;incontro di {b.previous_label}: quell&apos;orario non vale più.</Notice>
        ) : null}
        {b.status === "asked" ? (
          <Text style={styles.body}>
            {b.previous_label ? `L'incontro di ${b.previous_label} non c'è più. ` : ""}Lo abbiamo detto a {name}. Se vuoi, scrivi in chat i
            giorni e le ore che vanno bene per te.
          </Text>
        ) : null}
        {b.status === "cancelled" ? (
          <Text style={styles.body}>
            {b.by === "person"
              ? `Hai disdetto l'incontro di ${b.previous_label}. Lo abbiamo detto a ${name}. Puoi chiedere altri orari quando vuoi, oppure scegliere un altro psicologo: non devi spiegare il motivo.`
              : b.previous_label
                ? `${name} ha disdetto l'incontro di ${b.previous_label}. Puoi chiedere altri orari, scrivere in chat, oppure scegliere un altro psicologo.`
                : `${name} ha ritirato gli orari che ti aveva proposto. Puoi chiederne altri, o scrivere in chat.`}
          </Text>
        ) : null}
        {b.status === "past" ? <Text style={styles.body}>Vi siete dati appuntamento {b.label}. Per i prossimi incontri accordatevi in chat.</Text> : null}

        {b.status === "booked" && b.by === "person" && b.previous_label && !asking ? (
          <Text style={styles.body} testID="booking-was">Spostato: prima era {b.previous_label}.</Text>
        ) : null}
        {b.status === "booked" ? <MeetingCard b={b} person calendar={`/sessions/${sid}/booking/calendar-link`} /> : null}
        {b.status === "booked" && !asking && b.can_change ? (
          <Text style={styles.small}>Puoi spostarlo o disdirlo fino all&apos;ora di inizio. Se puoi, fallo in anticipo.</Text>
        ) : null}

        {choosing ? (
          <>
            {b.status === "booked" ? <Text {...h2} style={styles.sub}>Altri orari proposti</Text> : null}
            <View role="radiogroup" aria-label="Orari proposti" style={{ gap: spacing.sm }}>
              {slots.map((s, i) => {
                const on = picked === s.id;
                return (
                  <Pressable
                    key={s.id}
                    testID={`booking-slot-${i}`}
                    accessibilityRole="radio"
                    aria-checked={on}
                    onPress={() => {
                      setPicked(s.id);
                      setError("");
                    }}
                    style={[styles.slot, on && styles.slotOn]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.slotText}>{s.label}</Text>
                      <Text style={styles.small}>{modeLabel(s.mode)}</Text>
                    </View>
                    <Feather name={on ? "check-circle" : "circle"} size={22} color={on ? colors.brandPrimary : colors.borderStrong} />
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.small}>Gli orari sono nell&apos;ora italiana.</Text>
            {b.status === "proposed" ? <MeetingDetails b={b} modes={slots.map((s) => s.mode)} person /> : null}
            {!b.identity_shared ? (
              b.has_identity ? (
                <Pressable
                  testID="booking-share-checkbox"
                  accessibilityRole="checkbox"
                  aria-checked={share}
                  onPress={() => {
                    setShare((v) => !v);
                    setError("");
                  }}
                  style={styles.share}
                >
                  <View style={[styles.check, share && styles.checkOn]}>
                    {share ? <Feather name="check" size={14} color={colors.onBrandPrimary} /> : null}
                  </View>
                  <Text style={styles.shareText}>
                    Condivido i miei dati con {name}: servono per l&apos;incontro e per la fattura.
                  </Text>
                </Pressable>
              ) : (
                <View style={styles.box} testID="booking-identity-needed">
                  <Text style={styles.shareText}>Prima di fissare l&apos;incontro completa i tuoi dati: servono allo psicologo e per la fattura.</Text>
                  <PrimaryButton testID="booking-identity-button" label="Completa i miei dati" variant="ghost" onPress={() => router.push("/story/identity")} />
                </View>
              )
            ) : null}
          </>
        ) : null}
        {usable && !slots.length && b.status === "proposed" ? (
          <Text style={styles.body} testID="booking-no-slots">Gli orari che ti aveva proposto non sono più disponibili. Puoi chiederne altri.</Text>
        ) : null}
        {asking === "move" && !slots.length ? (
          <Text style={styles.body}>Non ci sono altri orari già proposti. Puoi chiederne di nuovi: l&apos;incontro di adesso verrà disdetto.</Text>
        ) : null}
        {asking === "cancel" ? (
          <Notice testID="booking-cancel-ask">Vuoi disdire l&apos;incontro di {b.label}? Lo diremo subito a {name}. Non devi spiegare il motivo. Dopo potrai chiedere altri orari o scegliere un altro psicologo.</Notice>
        ) : null}
        {asking === "ask" ? (
          <Notice testID="booking-ask-ask">
            {b.status === "booked"
              ? `Se chiedi altri orari, l'incontro di ${b.label} viene disdetto subito.`
              : `Diremo a ${name} che questi orari non vanno bene. Non potrai più sceglierli.`}
          </Notice>
        ) : null}
      </ScrollView>

      <Footer emergencyID="booking-emergency-112">
        <ErrorText testID="booking-error" message={error} />
        {asking === "cancel" ? (
          <>
            <PrimaryButton testID="booking-cancel-confirm" label="Sì, disdici" loading={busy} onPress={() => act("cancel")} />
            <PrimaryButton testID="booking-back" label="No, torna indietro" variant="ghost" onPress={() => setAsking(null)} />
          </>
        ) : asking === "ask" ? (
          <>
            <PrimaryButton testID="booking-ask-confirm" label="Sì, chiedi altri orari" loading={busy} onPress={() => act("ask")} />
            <PrimaryButton testID="booking-back" label="No, torna indietro" variant="ghost" onPress={() => setAsking(null)} />
          </>
        ) : choosing ? (
          <>
            <PrimaryButton testID="booking-choose-button" label={asking === "move" ? "Sposta a questo orario" : "Confermo questo orario"} loading={busy} onPress={confirm} />
            <PrimaryButton testID="booking-ask-button" label="Nessuno va bene: chiedi altri orari" variant="ghost" onPress={() => setAsking("ask")} />
            {asking === "move" ? <PrimaryButton testID="booking-back" label="Torna indietro" variant="link" onPress={() => setAsking(null)} /> : other}
          </>
        ) : asking === "move" ? (
          <>
            <PrimaryButton testID="booking-ask-button" label="Chiedi altri orari" onPress={() => setAsking("ask")} />
            <PrimaryButton testID="booking-back" label="Torna indietro" variant="ghost" onPress={() => setAsking(null)} />
          </>
        ) : b.status === "booked" && b.can_change ? (
          <>
            {usable ? <PrimaryButton testID="booking-move-button" label="Sposta l'incontro" variant="ghost" onPress={() => setAsking("move")} /> : null}
            <PrimaryButton testID="booking-cancel-button" label="Disdici" variant="link" onPress={() => setAsking("cancel")} />
          </>
        ) : usable && (b.status === "proposed" || b.status === "cancelled") ? (
          <>
            <PrimaryButton testID="booking-ask-now-button" label="Chiedi altri orari" loading={busy} onPress={() => act("ask")} />
            {other ?? chat}
          </>
        ) : (
          <>
            {chat}
            {b.status === "past" ? other : null}
          </>
        )}
      </Footer>
    </View>
  );
}

function Notice({ children, testID }: { children: React.ReactNode; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.notice} testID={testID}>
      <Feather name="info" size={20} color={colors.onWarm} />
      <Text style={styles.noticeText}>{children}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.lg },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  sub: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  slot: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 64,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  slotOn: { borderColor: c.brandPrimary, borderWidth: 2 },
  slotText: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "600", color: c.onSurface },
  share: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  shareText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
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
  box: { padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, gap: spacing.md },
  notice: { flexDirection: "row", gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.warm },
  noticeText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
}));
