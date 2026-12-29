// Step 7: la "Scelta dell'AI" con i motivi; le altre opzioni restano dietro un tasto.
// Step 9: stato della richiesta; dopo un rifiuto o 48 ore senza risposta si sceglie un'altra opzione.
// Il punteggio lo calcola il server con le regole del PRD (vedi backend/matching.py).
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";

import { h1 } from "@/src/a11y";
import { ApiError, api } from "@/src/api";
import { BookingLink, PersonBooking, personLine } from "@/src/components/booking";
import { NotifyCard } from "@/src/components/notify-card";
import { RecoveryCard } from "@/src/components/recovery-card";
import { SessionEmergency } from "@/src/components/emergency";
import { AccountLink, DeleteNotice } from "@/src/components/retention";
import { SceneTree, useWide } from "@/src/components/desktop";
import { JOURNEY } from "@/src/components/tree";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { ErrorText, Footer, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { ChangeOption, MatchProposal, StorySession, fmtDate } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

// Quando conviene far notare che si può cambiare. Negli altri momenti c'è solo un link in fondo ("free")
const CHANGE_TEXT = {
  unavailable: { title: "In questo momento non è disponibile", body: "Puoi aspettare oppure scegliere un altro psicologo. Il tuo racconto resta: non devi rifarlo." },
  cancelled: { title: "Preferisci un altro psicologo?", body: "Dopo una disdetta puoi scegliere un'altra persona, senza spiegare il motivo. Il tuo racconto resta: non devi rifarlo." },
  no_reply: { title: "Non ti ha ancora risposto", body: "Sono passate più di 48 ore. Puoi aspettare ancora oppure scegliere un altro psicologo. Il tuo racconto resta: non devi rifarlo." },
  free: { title: "", body: "" },
} as const;

function MatchScreen() {
  const wide = useWide();
  const { height } = useWindowDimensions();
  const styles = useStyles();
  const { colors } = useTheme();
  const [session, setSession] = useState<StorySession | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState(0);

  const [unread, setUnread] = useState(0);
  const [change, setChange] = useState<ChangeOption | null>(null);
  const [booking, setBooking] = useState<PersonBooking | null>(null);
  const [changing, setChanging] = useState(false);
  const applySession = useCallback((s: StorySession) => {
    setSession(s);
    if (s.match?.status === "accepted")
      api<{ unread: number }>(`/sessions/${s.id}/chat/unread`, { auth: true })
        .then((d) => setUnread(d.unread))
        .catch(() => {});
    if (s.match?.status === "accepted")
      api<PersonBooking>(`/sessions/${s.id}/booking`, { auth: true })
        .then(setBooking)
        .catch(() => {});
    else setBooking(null);
    if (s.match?.status === "accepted" || s.match?.status === "pending")
      api<{ change: ChangeOption | null }>(`/sessions/${s.id}/match/change`, { auth: true })
        .then((d) => setChange(d.change))
        .catch(() => {});
    else setChange(null);
    const m = s.match;
    const gone = new Set([...(m?.tried_ids ?? []), ...(m?.chosen_id ? [m.chosen_id] : [])]);
    setSelected(m?.proposals.find((p) => !gone.has(p.psychologist.id))?.psychologist.id ?? null);
  }, []);

  // Legge il racconto; la proposta si calcola ogni volta che le scelte cambiano, dopo la scelta resta quella
  const fetchSession = useCallback(async (): Promise<StorySession | null> => {
    const s = await api<StorySession | null>("/sessions/current", { auth: true });
    if (!s?.choices) {
      router.replace("/story/choices");
      return null;
    }
    return s.match ? s : api<StorySession>(`/sessions/${s.id}/match`, { method: "POST", auth: true });
  }, []);

  const load = useCallback(
    () =>
      fetchSession()
        .then((s) => {
          if (s) applySession(s);
          setError("");
        })
        .catch((e: any) => setError(e.message)),
    [fetchSession, applySession],
  );

  // Si aggiorna ogni volta che si torna qui (es. dalla chat)
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function choose() {
    if (!session || !selected) return;
    setBusy(true);
    setError("");
    try {
      const s = await api<StorySession>(`/sessions/${session.id}/match/choose`, {
        method: "POST",
        auth: true,
        body: { psychologist_id: selected },
      });
      applySession(s);
      setConfirming(false);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 409) {
        // La situazione è cambiata, o la risposta alla domanda per tutti non era arrivata: si rilegge e, se manca, si richiede
        await load();
        setAsk((n) => n + 1);
        setConfirming(false);
      }
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function changePsychologist() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      applySession(await api<StorySession>(`/sessions/${session.id}/match/change`, { method: "POST", auth: true }));
    } catch (e: any) {
      setError(e.message);
      load();
    } finally {
      setChanging(false);
      setBusy(false);
    }
  }

  const match = session?.match;
  if (!match) {
    return <LoadScreen testID="match" error={error} emergency />;
  }

  const status = match.status;
  const chosen = match.proposals.find((p) => p.psychologist.id === match.chosen_id);

  // Step 9: richiesta in attesa o accettata
  if (chosen && (status === "pending" || status === "accepted")) {
    const pending = status === "pending";
    const bookingText = booking ? personLine(booking) : null;
    const name = chosen.psychologist.name;
    const toBook = booking?.status === "proposed"; // lo psicologo ha mandato gli orari: tocca alla persona
    return (
      <View style={styles.root} testID="match-chosen">
        <SessionEmergency key={ask} session={session} moment="analysis" />
        <TopBar progress={pending ? PROGRESS.waiting : PROGRESS.accepted} testID="match-topbar" />
        <ScrollView contentContainerStyle={styles.content}>
          {/* L'albero fiorisce quando lo psicologo accetta */}
          <View style={wide ? null : styles.treeWrap}>
            {/* Più piccolo che nelle altre schermate: qui conta vedere la risposta */}
            <SceneTree width={pending ? 220 : height < 720 ? 110 : 160} lights={false} growth={pending ? JOURNEY.proposal : JOURNEY.accepted} bloom={!pending} leaves testID={pending ? "match-tree" : "match-tree-bloom"} />
          </View>
          <View style={[styles.state, pending ? styles.statePending : styles.stateOk]} testID={`match-status-${status}`}>
            <Feather name={pending ? "clock" : "check-circle"} size={22} color={pending ? colors.onWarm : colors.onBrandTertiary} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.stateTitle}>{pending ? "Richiesta inviata" : "Richiesta accettata"}</Text>
              <Text style={styles.small}>
                {pending
                  ? `Abbiamo inviato il tuo racconto riletto, la sintesi e le tue preferenze. Ha tempo fino a ${fmtDate(match.expires_at)} per rispondere.`
                  : toBook
                    ? bookingText
                    : bookingText
                      ? "Potete scrivervi in chat quando volete."
                      : "Qui troverai gli orari per il primo incontro. Intanto potete scrivervi in chat."}
              </Text>
            </View>
          </View>
          {/* Se c'è da scegliere un orario, il bottone è in fondo allo schermo */}
          {bookingText && !toBook ? <BookingLink testID="match-booking" text={bookingText} onPress={() => router.push("/story/booking")} /> : null}
          <Text {...h1} style={styles.title}>{chosen.psychologist.name}</Text>
          {/* La scheda è quella di quando è stato proposto: se la verifica non vale più, non va mostrata */}
          <Card
            p={change?.reason === "unavailable" ? { ...chosen, psychologist: { ...chosen.psychologist, albo_verified: false } } : chosen}
            testID="match-chosen-card"
          />
          {change && (change.reason !== "free" || changing) ? (
            <View style={styles.change} testID="match-change-box">
              <Text style={styles.stateTitle}>{changing ? "Vuoi cambiare psicologo?" : CHANGE_TEXT[change.reason].title}</Text>
              <Text style={styles.small}>
                {changing
                  ? `${name} non vedrà più il tuo racconto${pending ? "" : " e i dati che hai condiviso, e la vostra chat verrà cancellata"}. Non dovrai spiegare il motivo, ma non potrai più tornare da ${name}.`
                  : CHANGE_TEXT[change.reason].body}
              </Text>
              {changing && booking?.status === "booked" ? (
                <Text style={styles.stateTitle} testID="match-change-meeting">L&apos;incontro di {booking.label} verrà disdetto.</Text>
              ) : null}
              {changing && !pending ? (
                <Text style={styles.small}>
                  Se hai firmato il suo consenso informato, potrà ancora scaricarlo per 30 giorni: è un documento che deve conservare.
                </Text>
              ) : null}
              {changing ? (
                <>
                  <Text style={styles.small}>Il tuo racconto resta: non devi rifarlo. Avrai almeno 7 giorni per scegliere un&apos;altra persona.</Text>
                  <PrimaryButton testID="match-change-confirm-button" label="Sì, scelgo un altro" loading={busy} onPress={changePsychologist} />
                  <PrimaryButton testID="match-change-cancel-button" label="Torna indietro" variant="ghost" onPress={() => setChanging(false)} />
                </>
              ) : (
                <PrimaryButton testID="match-change-button" label="Scegli un altro psicologo" variant="ghost" onPress={() => setChanging(true)} />
              )}
            </View>
          ) : null}
          <ErrorText testID="match-change-error" message={error} />
          {pending ? (
            <>
              <Text style={styles.small}>Se non risponde in tempo, ti chiederemo di scegliere un&apos;altra persona.</Text>
              <NotifyCard kind="person" testID="match-notify" />
            </>
          ) : null}
          {change?.reason === "free" && !changing ? (
            <Pressable testID="match-change-link" accessibilityRole="button" onPress={() => setChanging(true)} style={styles.link}>
              <Text style={styles.linkText}>{pending ? "Hai cambiato idea? Scegli un'altra persona" : "Non ti trovi bene? Cambia psicologo"}</Text>
            </Pressable>
          ) : null}
          <RecoveryCard testID="match-recovery" />
          <Pressable testID="match-refresh-button" accessibilityRole="button" onPress={load} style={styles.link}>
            <Text style={styles.linkText}>Aggiorna</Text>
          </Pressable>
          <AccountLink testID="match-account-link" />
        </ScrollView>
        {/* Accettata: quello che si può fare adesso resta sempre in vista, anche sui telefoni piccoli */}
        <Footer emergencyID="match-emergency-112">
          {toBook ? (
            <PrimaryButton testID="match-booking" label={booking?.previous_label ? "Scegli un nuovo orario" : "Scegli l'orario"} onPress={() => router.push("/story/booking")} />
          ) : null}
          {pending ? null : (
            <PrimaryButton
              testID="match-open-chat-button"
              variant={toBook ? "ghost" : "primary"}
              label={unread ? `Apri la chat (${unread === 1 ? "1 nuovo messaggio" : `${unread} nuovi messaggi`})` : "Apri la chat"}
              onPress={() => router.push("/story/chat")}
            />
          )}
        </Footer>
      </View>
    );
  }

  // Chi ha rifiutato o non ha risposto non si può scegliere di nuovo
  const unavailable = new Set([...match.tried_ids, ...(match.chosen_id ? [match.chosen_id] : [])]);
  const available = match.proposals.filter((p) => !unavailable.has(p.psychologist.id));
  const retry = !!chosen && (status === "declined" || status === "expired" || status === "ended");
  const [first, ...others] = available;
  const selectedName = available.find((p) => p.psychologist.id === selected)?.psychologist.name;

  if (!first) {
    return (
      <View style={styles.root} testID="match-empty">
        <SessionEmergency key={ask} session={session} moment="analysis" />
        <TopBar progress={PROGRESS.match} testID="match-topbar" />
        <ScrollView contentContainerStyle={styles.content}>
          {retry ? <RetryBanner name={chosen!.psychologist.name} status={status} byPerson={match.ended_by === "person"} /> : null}
          <Text {...h1} style={styles.title}>Per ora non abbiamo trovato lo psicologo giusto.</Text>
          <Text style={styles.body}>
            {retry
              ? "Non ci sono altre opzioni con le tue scelte di adesso. Puoi provare a cambiare temi o preferenze."
              : "Nessuno degli psicologi disponibili si occupa dei temi che hai scelto. Puoi provare a cambiare le tue scelte."}
          </Text>
          <DeleteNotice deleteAt={session.delete_at} testID="match-delete-notice" />
          <AccountLink testID="match-account-link" />
        </ScrollView>
        <Footer emergencyID="match-emergency-112">
          <PrimaryButton testID="match-edit-choices-button" label="Cambia le mie scelte" onPress={() => router.replace("/story/choices")} />
        </Footer>
      </View>
    );
  }

  // Ha chiesto incontri di persona e nessuna delle proposte riceve nella sua città: si dice subito, in alto
  const city = session.choices?.mode === "di persona" ? session.choices.city : null;
  const nobodyNear = !!city && !available.some((p) => p.reasons.some((r) => r.startsWith("Riceve di persona a ")));
  // Ha indicato i suoi orari e nessuna delle proposte ha posto in quei momenti (0 = combacia, vedi backend/hours.py)
  const nobodyFree = !!session.choices?.hours?.length && !available.some((p) => p.hours_rank === 0);
  const isAiChoice = first.psychologist.id === match.proposals[0]?.psychologist.id;
  return (
    <View style={styles.root} testID="match-screen">
      <SessionEmergency key={ask} session={session} moment="analysis" />
      <TopBar progress={PROGRESS.match} testID="match-topbar" />
      <ScrollView contentContainerStyle={styles.content}>
        {retry ? <RetryBanner name={chosen!.psychologist.name} status={status} byPerson={match.ended_by === "person"} /> : null}
        <Text {...h1} style={styles.title}>
          {retry || !isAiChoice
            ? "Scegli un'altra opzione"
            : nobodyNear
              ? `Non abbiamo ancora trovato nessuno a ${city}`
            : first.psychologist.gender === "donna"
              ? "Una psicologa adatta a te"
              : "Uno psicologo adatto a te"}
        </Text>
        <Text style={styles.body} testID="match-intro">
          {nobodyNear
            ? `${retry || !isAiChoice ? `Tra le opzioni rimaste nessuno riceve a ${city}. ` : ""}Ti proponiamo chi si occupa dei tuoi temi ma riceve in un'altra città o solo online. Puoi scegliere tra queste persone, oppure cambiare le tue preferenze.`
            : "In base ai temi e alle preferenze che hai confermato."}
        </Text>
        {nobodyFree ? (
          <View style={styles.hours} testID="match-nobody-free">
            <Feather name="clock" size={20} color={colors.onWarm} style={{ marginTop: 2 }} />
            <Text style={styles.hoursText}>
              Nessuna di queste proposte ha posto negli orari che hai indicato. In ogni scheda leggi l&apos;orario più vicino, se lo conosciamo. Puoi scegliere lo
              stesso e metterti d&apos;accordo in chat, oppure aggiungere altri orari.
            </Text>
          </View>
        ) : null}
        <Card p={first} selected={selected === first.psychologist.id} onPress={() => setSelected(first.psychologist.id)} testID="match-first" />

        {others.length ? (
          <Pressable
            testID="match-show-others-button"
            onPress={() => setShowOthers((v) => !v)}
            style={styles.othersToggle}
            accessibilityRole="button"
          >
            <Text style={styles.othersText}>
              {showOthers ? "Nascondi le altre opzioni" : others.length === 1 ? "Vedi un'altra opzione" : `Vedi altre ${others.length} opzioni`}
            </Text>
            <Feather name={showOthers ? "chevron-up" : "chevron-down"} size={18} color={colors.brandPrimary} />
          </Pressable>
        ) : null}
        {showOthers
          ? others.map((p, i) => (
              <Card
                key={p.psychologist.id}
                p={p}
                selected={selected === p.psychologist.id}
                onPress={() => setSelected(p.psychologist.id)}
                testID={`match-other-${i}`}
              />
            ))
          : null}

        <Pressable testID="match-edit-choices-link" accessibilityRole="link" onPress={() => router.replace("/story/choices")} style={styles.link}>
          <Text style={styles.linkText}>Cambia temi, orari o preferenze</Text>
        </Pressable>
        <ErrorText testID="match-error" message={error} />
        <DeleteNotice deleteAt={session.delete_at} testID="match-delete-notice" />
        <AccountLink testID="match-account-link" />
      </ScrollView>
      <Footer emergencyID="match-emergency-112">
        {confirming ? (
          <View style={{ gap: spacing.sm }} testID="match-confirm-box">
            <Text style={styles.small}>
              Confermi {selectedName}? Riceverà {session.mode === "audio" ? "la trascrizione riletta del tuo audio" : "il tuo racconto riletto"}, la sintesi fatta dall&apos;intelligenza artificiale e le tue preferenze. Per la tua sicurezza vedrà anche la tua risposta alla nostra domanda e se ti abbiamo mostrato i numeri di aiuto. Avrà 48 ore per rispondere.
            </Text>
            <PrimaryButton testID="match-confirm-choose-button" label="Sì, confermo" loading={busy} onPress={choose} />
            <PrimaryButton testID="match-cancel-choose-button" label="Torna indietro" variant="ghost" onPress={() => setConfirming(false)} />
          </View>
        ) : (
          <PrimaryButton
            testID="match-choose-button"
            label={`Scelgo ${selectedName ?? ""}`.trim()}
            disabled={!selectedName}
            onPress={() => setConfirming(true)}
          />
        )}
      </Footer>
    </View>
  );
}

function RetryBanner({ name, status, byPerson }: { name: string; status: string | null; byPerson: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[styles.state, styles.statePending]} testID="match-retry-banner">
      <Feather name="info" size={22} color={colors.onWarm} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.stateTitle}>{byPerson ? "Puoi scegliere un altro psicologo" : `${name} non è disponibile`}</Text>
        <Text style={styles.small}>
          {byPerson
            ? `${name} non vede più il tuo racconto e i tuoi dati.`
            : status === "expired"
            ? "Non ha risposto entro 48 ore. Il tuo racconto non è più visibile per questo professionista."
            : status === "ended"
              ? "Ha lasciato AscoltaMente. La vostra chat è stata cancellata: puoi scegliere un altro professionista."
              : "Non può seguirti in questo momento. Il tuo racconto non è più visibile per questo professionista."}
        </Text>
      </View>
    </View>
  );
}

/** Le iniziali del nome, senza il titolo: "Dott.ssa Giulia Prova" -> "GP". */
function initials(name: string) {
  const words = name.split(/\s+/).filter((w) => w && !w.endsWith(".") && !/^(dott|dr|prof)/i.test(w));
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}

/** Un'icona per ogni motivo. Quelli che non corrispondono a ciò che la persona ha chiesto devono notarsi. */
function reasonIcon(r: string) {
  if (/^Non ha|^Non fa|solo sedute online|, ma a |sopra il tuo budget|avevi indicato/.test(r)) return "info";
  if (r.startsWith("Si occupa")) return "heart";
  if (r.includes("quando puoi tu")) return "clock";
  if (r.startsWith("La tariffa")) return "tag";
  if (r.includes("come preferivi")) return "user-check";
  return r.includes("online") ? "video" : "map-pin";
}

function Card({ p, selected, onPress, testID }: { p: MatchProposal; selected?: boolean; onPress?: () => void; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const ps = p.psychologist;
  const where = [ps.modes.includes("online") ? "Online" : null, ps.modes.includes("di persona") ? `Di persona a ${ps.city}` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "radio" : undefined}
      aria-checked={onPress ? !!selected : undefined}
      style={[styles.card, selected && styles.cardOn]}
    >
      <View style={styles.cardHead}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials(ps.name)}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.name}>{ps.name}</Text>
          {ps.albo_verified ? (
            <View style={styles.verified}>
              <Feather name="shield" size={14} color={colors.success} />
              <Text style={styles.verifiedText}>{ps.gender === "donna" ? "Verificata" : "Verificato"} sull&apos;Albo</Text>
            </View>
          ) : null}
          {ps.albo_verified && ps.psychotherapist ? (
            <Text style={styles.small} testID={`${testID}-psychotherapist`}>
              Anche psicoterapeuta: ha una specializzazione in più, per fare psicoterapia.
            </Text>
          ) : null}
        </View>
        {onPress ? <Feather name={selected ? "check-circle" : "circle"} size={22} color={selected ? colors.brandPrimary : colors.borderControl} /> : null}
      </View>
      <Text style={styles.small}>
        {where} · {ps.fee_eur} € a seduta
      </Text>
      {ps.demo ? (
        <View style={styles.badge} testID={`${testID}-demo`}>
          <Text style={styles.badgeText}>Profilo di prova</Text>
        </View>
      ) : null}
      <View style={styles.reasons}>
        {p.reasons.map((r) => {
          const icon = reasonIcon(r);
          return (
            <View key={r} style={styles.reason}>
              <Feather name={icon} size={18} color={icon === "info" ? colors.onWarm : colors.success} style={{ marginTop: 1 }} />
              <Text style={styles.reasonText}>{r}</Text>
            </View>
          );
        })}
      </View>
      {ps.bio ? <Text style={styles.bio}>«{ps.bio}»</Text> : null}
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  treeWrap: { alignItems: "center", paddingVertical: spacing.sm },
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  hours: { flexDirection: "row", gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.warm },
  hoursText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  card: {
    padding: spacing.lg,
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  cardOn: { borderColor: c.brandPrimary, borderWidth: 2 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: c.warmStrong },
  avatarText: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onWarm },
  verified: { flexDirection: "row", alignItems: "center", gap: 6 },
  verifiedText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.success },
  reasons: { gap: spacing.sm, marginTop: spacing.xs },
  bio: {
    fontFamily: fonts.displayItalic,
    fontSize: fontSize.lg,
    lineHeight: 24,
    color: c.onSurface,
    marginTop: spacing.xs,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: c.divider,
  },
  name: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: c.surfaceTertiary,
  },
  badgeText: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.onBrandTertiary },
  reason: { flexDirection: "row", gap: spacing.md },
  reasonText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  othersToggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, minHeight: 48 },
  othersText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
  link: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  state: { flexDirection: "row", gap: spacing.md, padding: spacing.lg, borderRadius: radius.md },
  statePending: { backgroundColor: c.warm },
  change: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
  stateOk: { backgroundColor: c.brandTertiary },
  stateTitle: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  linkText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.muted, textDecorationLine: "underline" },
}));

export default retryable(MatchScreen);
