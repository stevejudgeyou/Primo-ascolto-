// Step 7: la "Scelta dell'AI" con i motivi; le altre opzioni restano dietro un tasto.
// Step 9: stato della richiesta; dopo un rifiuto o 48 ore senza risposta si sceglie un'altra opzione.
// Il punteggio lo calcola il server con le regole del PRD (vedi backend/matching.py).
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";

import { api } from "@/src/api";
import { NotifyCard } from "@/src/components/notify-card";
import { AccountLink, DeleteNotice } from "@/src/components/retention";
import { JOURNEY, Tree } from "@/src/components/tree";
import {
  EmergencyNote,
  ErrorText,
  Footer,
  PrimaryButton,
  TopBar,
} from "@/src/components/ui";
import { MatchProposal, StorySession, fmtDate } from "@/src/story";
import {
  fontSize,
  fonts,
  makeStyles,
  radius,
  spacing,
  useTheme,
} from "@/src/theme";

export default function MatchScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [session, setSession] = useState<StorySession | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [unread, setUnread] = useState(0);
  const applySession = useCallback((s: StorySession) => {
    setSession(s);
    if (s.match?.status === "accepted")
      api<{ unread: number }>(`/sessions/${s.id}/chat/unread`, { auth: true })
        .then((d) => setUnread(d.unread))
        .catch(() => {});
    const m = s.match;
    const gone = new Set([
      ...(m?.tried_ids ?? []),
      ...(m?.chosen_id ? [m.chosen_id] : []),
    ]);
    setSelected(
      m?.proposals.find((p) => !gone.has(p.psychologist.id))?.psychologist.id ??
        null,
    );
  }, []);

  // Legge il racconto; la proposta si calcola ogni volta che le scelte cambiano, dopo la scelta resta quella
  const fetchSession = useCallback(async (): Promise<StorySession | null> => {
    const s = await api<StorySession | null>("/sessions/current", {
      auth: true,
    });
    if (!s?.choices) {
      router.replace("/story/choices");
      return null;
    }
    return s.match
      ? s
      : api<StorySession>(`/sessions/${s.id}/match`, {
          method: "POST",
          auth: true,
        });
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
      const s = await api<StorySession>(
        `/sessions/${session.id}/match/choose`,
        {
          method: "POST",
          auth: true,
          body: { psychologist_id: selected },
        },
      );
      applySession(s);
      setConfirming(false);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const match = session?.match;
  if (!match) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? (
          <ErrorText testID="match-load-error" message={error} />
        ) : (
          <ActivityIndicator color={colors.brandPrimary} />
        )}
      </View>
    );
  }

  const status = match.status;
  const chosen = match.proposals.find(
    (p) => p.psychologist.id === match.chosen_id,
  );

  // Step 9: richiesta in attesa o accettata
  if (chosen && (status === "pending" || status === "accepted")) {
    const pending = status === "pending";
    return (
      <View style={styles.root} testID="match-chosen">
        <TopBar hideTree testID="match-topbar" bloom={!pending} />
        <ScrollView contentContainerStyle={styles.content}>
          {/* L'albero fiorisce quando lo psicologo accetta */}
          <View style={styles.treeWrap}>
            <Tree
              width={220}
              lights={false}
              growth={pending ? JOURNEY.proposal : JOURNEY.accepted}
              bloom={!pending}
              leaves
              testID={pending ? "match-tree" : "match-tree-bloom"}
            />
          </View>
          <View
            style={[
              styles.state,
              pending ? styles.statePending : styles.stateOk,
            ]}
            testID={`match-status-${status}`}
          >
            <Feather
              name={pending ? "clock" : "check-circle"}
              size={22}
              color={colors.onBrandTertiary}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.stateTitle}>
                {pending ? "Richiesta inviata" : "Richiesta accettata"}
              </Text>
              <Text style={styles.small}>
                {pending
                  ? `Abbiamo inviato il tuo racconto riletto e le tue preferenze. Ha tempo fino a ${fmtDate(match.expires_at)} per rispondere.`
                  : "Ora potete scrivervi in chat per mettervi d'accordo sul primo colloquio."}
              </Text>
            </View>
          </View>
          <Text style={styles.title}>{chosen.psychologist.name}</Text>
          <Card p={chosen} testID="match-chosen-card" />
          {pending ? (
            <>
              <Text style={styles.small}>
                Se non risponde in tempo, potrai scegliere un&apos;altra delle
                opzioni proposte.
              </Text>
              <NotifyCard kind="person" testID="match-notify" />
            </>
          ) : (
            <PrimaryButton
              testID="match-open-chat-button"
              label={
                unread
                  ? `Apri la chat (${unread === 1 ? "1 nuovo messaggio" : `${unread} nuovi messaggi`})`
                  : "Apri la chat"
              }
              onPress={() => router.push("/story/chat")}
            />
          )}
          <Pressable
            testID="match-refresh-button"
            onPress={load}
            style={styles.link}
          >
            <Text style={styles.linkText}>Aggiorna</Text>
          </Pressable>
          <EmergencyNote testID="match-emergency-112" />
          <AccountLink testID="match-account-link" />
        </ScrollView>
      </View>
    );
  }

  // Chi ha rifiutato o non ha risposto non si può scegliere di nuovo
  const unavailable = new Set([
    ...match.tried_ids,
    ...(match.chosen_id ? [match.chosen_id] : []),
  ]);
  const available = match.proposals.filter(
    (p) => !unavailable.has(p.psychologist.id),
  );
  const retry =
    !!chosen &&
    (status === "declined" || status === "expired" || status === "ended");
  const [first, ...others] = available;
  const selectedName = available.find((p) => p.psychologist.id === selected)
    ?.psychologist.name;

  if (!first) {
    return (
      <View style={styles.root} testID="match-empty">
        <TopBar growth={JOURNEY.proposal} testID="match-topbar" />
        <ScrollView contentContainerStyle={styles.content}>
          {retry ? (
            <RetryBanner name={chosen!.psychologist.name} status={status} />
          ) : null}
          <Text style={styles.title}>
            Per ora non abbiamo trovato lo psicologo giusto.
          </Text>
          <Text style={styles.body}>
            {retry
              ? "Non ci sono altre opzioni con le tue scelte di adesso. Puoi provare a cambiare temi o preferenze."
              : "Nessuno degli psicologi disponibili si occupa dei temi che hai scelto. Puoi provare a cambiare le tue scelte."}
          </Text>
          <DeleteNotice
            deleteAt={session.delete_at}
            testID="match-delete-notice"
          />
          <EmergencyNote testID="match-emergency-112" />
          <AccountLink testID="match-account-link" />
        </ScrollView>
        <Footer>
          <PrimaryButton
            testID="match-edit-choices-button"
            label="Cambia le mie scelte"
            onPress={() => router.replace("/story/choices")}
          />
        </Footer>
      </View>
    );
  }

  const isAiChoice =
    first.psychologist.id === match.proposals[0]?.psychologist.id;
  return (
    <View style={styles.root} testID="match-screen">
      <TopBar growth={JOURNEY.proposal} testID="match-topbar" />
      <ScrollView contentContainerStyle={styles.content}>
        {retry ? (
          <RetryBanner name={chosen!.psychologist.name} status={status} />
        ) : null}
        <Text style={styles.kicker}>
          {isAiChoice ? "TI PROPONIAMO" : "UN'ALTRA OPZIONE"}
        </Text>
        <Text style={styles.title}>
          {retry ? "Scegli un'altra opzione" : "Lo psicologo più adatto a te"}
        </Text>
        <Text style={styles.body}>
          L&apos;abbiamo scelto in base ai temi e alle preferenze che hai
          confermato.
        </Text>
        <Card
          p={first}
          selected={selected === first.psychologist.id}
          onPress={() => setSelected(first.psychologist.id)}
          testID="match-first"
        />

        {others.length ? (
          <Pressable
            testID="match-show-others-button"
            onPress={() => setShowOthers((v) => !v)}
            style={styles.othersToggle}
            accessibilityRole="button"
          >
            <Text style={styles.othersText}>
              {showOthers
                ? "Nascondi le altre opzioni"
                : others.length === 1
                  ? "Vedi un'altra opzione"
                  : `Vedi altre ${others.length} opzioni`}
            </Text>
            <Feather
              name={showOthers ? "chevron-up" : "chevron-down"}
              size={18}
              color={colors.brandPrimary}
            />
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

        <Pressable
          testID="match-edit-choices-link"
          onPress={() => router.replace("/story/choices")}
          style={styles.link}
        >
          <Text style={styles.linkText}>Cambia temi o preferenze</Text>
        </Pressable>
        <ErrorText testID="match-error" message={error} />
        <DeleteNotice
          deleteAt={session.delete_at}
          testID="match-delete-notice"
        />
        <EmergencyNote testID="match-emergency-112" />
        <AccountLink testID="match-account-link" />
      </ScrollView>
      <Footer>
        {confirming ? (
          <View style={{ gap: spacing.sm }} testID="match-confirm-box">
            <Text style={styles.small}>
              Confermi {selectedName}? Gli invieremo il tuo racconto riletto e
              le tue preferenze. Avrà 48 ore per rispondere.
            </Text>
            <PrimaryButton
              testID="match-confirm-choose-button"
              label="Sì, confermo"
              loading={busy}
              onPress={choose}
            />
            <PrimaryButton
              testID="match-cancel-choose-button"
              label="Torna indietro"
              variant="ghost"
              onPress={() => setConfirming(false)}
            />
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

function RetryBanner({
  name,
  status,
}: {
  name: string;
  status: string | null;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View
      style={[styles.state, styles.statePending]}
      testID="match-retry-banner"
    >
      <Feather name="info" size={22} color={colors.onBrandTertiary} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.stateTitle}>{name} non è disponibile</Text>
        <Text style={styles.small}>
          {status === "expired"
            ? "Non ha risposto entro 48 ore. Il tuo racconto non è più visibile per questo professionista."
            : status === "ended"
              ? "Ha lasciato Radura. La vostra chat è stata cancellata: puoi scegliere un altro professionista."
              : "Non può seguirti in questo momento. Il tuo racconto non è più visibile per questo professionista."}
        </Text>
      </View>
    </View>
  );
}

function Card({
  p,
  selected,
  onPress,
  testID,
}: {
  p: MatchProposal;
  selected?: boolean;
  onPress?: () => void;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const ps = p.psychologist;
  const where = [
    ps.modes.includes("online") ? "Online" : null,
    ps.modes.includes("di persona") ? `Di persona a ${ps.city}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "radio" : undefined}
      accessibilityState={onPress ? { selected: !!selected } : undefined}
      style={[styles.card, selected && styles.cardOn]}
    >
      <View style={styles.cardHead}>
        <View style={styles.avatar}>
          <Feather name="user" size={22} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{ps.name}</Text>
          <Text style={styles.small}>{where}</Text>
          <Text style={styles.small}>{ps.fee_eur} € a seduta</Text>
        </View>
        {onPress ? (
          <Feather
            name={selected ? "check-circle" : "circle"}
            size={22}
            color={selected ? colors.brandPrimary : colors.borderStrong}
          />
        ) : null}
      </View>
      <View style={styles.badges}>
        {ps.albo_verified ? (
          <View style={styles.badge}>
            <Feather name="shield" size={12} color={colors.onBrandTertiary} />
            <Text style={styles.badgeText}>Verificato sull&apos;Albo</Text>
          </View>
        ) : null}
        {ps.demo ? (
          <View
            style={[styles.badge, styles.badgeDemo]}
            testID={`${testID}-demo`}
          >
            <Text style={styles.badgeText}>Profilo di prova</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.why}>Perché te lo proponiamo</Text>
      {p.reasons.map((r) => (
        <View key={r} style={styles.reason}>
          <Text style={styles.bullet}>•</Text>
          <Text style={styles.reasonText}>{r}</Text>
        </View>
      ))}
      {ps.bio ? <Text style={styles.small}>{ps.bio}</Text> : null}
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  treeWrap: { alignItems: "center", paddingVertical: spacing.sm },
  root: { flex: 1, backgroundColor: c.surface },
  center: {
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  kicker: {
    fontFamily: fonts.text,
    fontSize: fontSize.sm,
    letterSpacing: 2,
    color: c.muted,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 36,
    color: c.onSurface,
  },
  body: {
    fontFamily: fonts.text,
    fontSize: fontSize.lg,
    lineHeight: 24,
    color: c.muted,
  },
  small: {
    fontFamily: fonts.text,
    fontSize: fontSize.base,
    lineHeight: 20,
    color: c.muted,
  },
  card: {
    padding: spacing.lg,
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  cardOn: { borderColor: c.brandPrimary, borderWidth: 2 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.brandTertiary,
  },
  name: {
    fontFamily: fonts.display,
    fontSize: fontSize.xl,
    color: c.onSurface,
  },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: c.brandTertiary,
  },
  badgeDemo: { backgroundColor: c.surfaceTertiary },
  badgeText: {
    fontFamily: fonts.text,
    fontSize: fontSize.sm,
    color: c.onBrandTertiary,
  },
  why: {
    fontFamily: fonts.text,
    fontSize: fontSize.base,
    fontWeight: "700",
    color: c.onSurface,
    marginTop: spacing.xs,
  },
  reason: { flexDirection: "row", gap: spacing.xs },
  bullet: {
    fontFamily: fonts.text,
    fontSize: fontSize.base,
    lineHeight: 20,
    color: c.brandPrimary,
  },
  reasonText: {
    flex: 1,
    fontFamily: fonts.text,
    fontSize: fontSize.base,
    lineHeight: 20,
    color: c.onSurface,
  },
  othersToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    minHeight: 48,
  },
  othersText: {
    fontFamily: fonts.text,
    fontSize: fontSize.base,
    fontWeight: "600",
    color: c.brandPrimary,
  },
  link: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  state: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
  },
  statePending: { backgroundColor: c.surfaceTertiary },
  stateOk: { backgroundColor: c.brandTertiary },
  stateTitle: {
    fontFamily: fonts.text,
    fontSize: fontSize.lg,
    fontWeight: "700",
    color: c.onSurface,
  },
  linkText: {
    fontFamily: fonts.text,
    fontSize: fontSize.base,
    color: c.muted,
    textDecorationLine: "underline",
  },
}));
