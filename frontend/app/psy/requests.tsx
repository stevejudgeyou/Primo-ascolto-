// Step 9: le richieste arrivate allo psicologo. Prima quelle con priorità.
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { h1, h2 } from "@/src/a11y";
import { ApiError, api, setPsyToken } from "@/src/api";
import { useWide } from "@/src/components/desktop";
import { BookingSummary, psyLine, SoonCard } from "@/src/components/booking";
import { KeptDocuments } from "@/src/components/kept-documents";
import { NotifyCard } from "@/src/components/notify-card";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { ErrorText, TopBar } from "@/src/components/ui";
import { fmtDate } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export type PsyRequest = {
  id: string;
  alias: string;
  status: "pending" | "accepted";
  priority: boolean;
  chosen_at: string;
  expires_at: string;
  themes: string[];
  mode: string | null;
  city: string | null;
  max_budget_eur: number | null;
  booking: BookingSummary | null; // il primo incontro, se se n'è già parlato
  unread: number;
  unread_risk: boolean;
};

export default function PsyRequests() {
  const styles = useScreenStyles();
  const own = useStyles();
  const wide = useWide();
  const { colors } = useTheme();
  const [items, setItems] = useState<PsyRequest[] | null>(null);
  const [pendingProfile, setPendingProfile] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<{ requests: PsyRequest[] }>("/psy/requests", { auth: "psy" })
        .then((d) => {
          setItems(d.requests);
          setError("");
        })
        .catch(async (e: any) => {
          if (e instanceof ApiError && e.status === 401) {
            await setPsyToken(null);
            return router.replace("/psy/login");
          }
          if (e instanceof ApiError && e.status === 403) {
            setPendingProfile(true);
            return setItems([]);
          }
          setError(e.message);
        }),
    [],
  );

  // Si aggiorna ogni volta che si torna su questa schermata
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const pending = items?.filter((r) => r.status === "pending") ?? [];
  const accepted = items?.filter((r) => r.status === "accepted") ?? [];
  // Gli incontri di oggi, poi quelli di domani, in ordine di orario ("oggi alle 09:00" < "domani alle 08:00")
  const order = (r: PsyRequest) => (r.booking?.soon ?? "").replace("oggi", "1").replace("domani", "2");
  const soon = accepted.filter((r) => r.booking?.soon).sort((x, y) => order(x).localeCompare(order(y)));

  return (
    <View style={styles.root} testID="psy-requests-screen">
      <TopBar testID="psy-requests-topbar" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.kicker}>AREA PSICOLOGI</Text>
        <Text {...h1} style={styles.title}>Richieste</Text>
        {wide ? null : ( // su computer c'è il menu in alto
          <>
            <Pressable testID="psy-requests-profile-link" accessibilityRole="link" onPress={() => router.push("/psy/profile")} style={own.profileLink}>
              <Feather name="user" size={18} color={colors.brandPrimary} />
              <Text style={own.profileText}>Il mio profilo</Text>
            </Pressable>
            <Pressable testID="psy-requests-supervision-link" accessibilityRole="link" onPress={() => router.push("/psy/supervision")} style={own.profileLink}>
              <Feather name="users" size={18} color={colors.brandPrimary} />
              <Text style={own.profileText}>Supervisione tra colleghi</Text>
            </Pressable>
          </>
        )}
        {!pendingProfile ? <NotifyCard kind="psy" testID="psy-requests-notify" /> : null}
        {soon.map((r) => (
          <SoonCard
            key={r.id}
            testID={`psy-soon-${r.id}`}
            text={`${r.alias}: incontro ${r.booking?.soon}`}
            onPress={() => router.push({ pathname: "/psy/booking/[id]", params: { id: r.id } })}
          />
        ))}
        <KeptDocuments />

        {!items ? (
          error ? <ErrorText testID="psy-requests-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />
        ) : pendingProfile ? (
          <View style={own.empty} testID="psy-requests-not-verified">
            <Text {...h2} style={own.emptyTitle}>Profilo in verifica</Text>
            <Text style={styles.body}>Riceverai le richieste dopo il controllo della tua iscrizione all&apos;Albo.</Text>
          </View>
        ) : items.length === 0 ? (
          <View style={own.empty} testID="psy-requests-empty">
            <Text {...h2} style={own.emptyTitle}>Nessuna richiesta, per ora.</Text>
            <Text style={styles.body}>Quando una persona ti sceglie, la trovi qui. Hai 48 ore per rispondere.</Text>
          </View>
        ) : (
          <>
            {pending.length ? <Text {...h2} style={own.section}>In attesa di risposta</Text> : null}
            {pending.map((r, i) => (
              <RequestRow key={r.id} r={r} testID={`psy-request-${i}`} />
            ))}
            {accepted.length ? <Text {...h2} style={own.section}>Accettate</Text> : null}
            {accepted.map((r, i) => (
              <RequestRow key={r.id} r={r} testID={`psy-accepted-${i}`} />
            ))}
          </>
        )}
        <Pressable testID="psy-requests-refresh" accessibilityRole="button" onPress={load} style={styles.link}>
          <Text style={styles.linkText}>Aggiorna</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function RequestRow({ r, testID }: { r: PsyRequest; testID: string }) {
  const own = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={() =>
        r.status === "accepted"
          ? router.push({ pathname: "/psy/chat/[id]", params: { id: r.id } })
          : router.push({ pathname: "/psy/request/[id]", params: { id: r.id } })
      }
      style={[own.row, ((r.priority && r.status === "pending") || r.unread_risk) && own.rowPriority]}
      accessibilityRole="button"
    >
      <View style={{ flex: 1, gap: 4 }}>
        <View style={own.rowHead}>
          <Text style={own.alias}>{r.alias}</Text>
          {r.priority && r.status === "pending" ? (
            <View style={own.priority} testID={`${testID}-priority`}>
              <Feather name="alert-triangle" size={12} color={colors.onError} />
              <Text style={own.priorityText}>Priorità</Text>
            </View>
          ) : null}
          {r.unread_risk ? (
            <View style={own.priority} testID={`${testID}-urgent`}>
              <Feather name="alert-triangle" size={12} color={colors.onError} />
              <Text style={own.priorityText}>Messaggio urgente</Text>
            </View>
          ) : null}
          {r.unread ? (
            <View style={own.unread} testID={`${testID}-unread`}>
              <Text style={own.unreadText}>{r.unread === 1 ? "1 nuovo" : `${r.unread} nuovi`}</Text>
            </View>
          ) : null}
        </View>
        <Text style={own.meta}>{r.themes.join(", ")}</Text>
        <Text style={own.meta}>
          {r.mode === "di persona" ? `Di persona a ${r.city}` : r.mode === "online" ? "Online" : "Online o di persona"}
          {r.max_budget_eur != null ? ` · fino a ${r.max_budget_eur} €` : ""}
        </Text>
        {r.status === "accepted" ? (
          <Text style={[own.meta, own.booking]} testID={`${testID}-booking`}>
            {r.booking ? psyLine(r.booking) : "Primo incontro da fissare"}
          </Text>
        ) : null}
        {r.status === "pending" ? <Text style={own.meta}>Rispondi entro {fmtDate(r.expires_at)}</Text> : null}
      </View>
      <Feather name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  profileLink: { flexDirection: "row", alignItems: "center", gap: spacing.xs, alignSelf: "flex-start", minHeight: 44 },
  profileText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
  section: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface, marginTop: spacing.md },
  empty: { padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, gap: spacing.xs },
  emptyTitle: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  rowPriority: { borderColor: c.error, borderWidth: 2 },
  rowHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  alias: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  meta: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  booking: { fontWeight: "600", color: c.brandPrimary },
  priority: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.error },
  unread: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.brandPrimary },
  unreadText: { fontFamily: fonts.text, fontSize: fontSize.sm, fontWeight: "700", color: c.onBrandPrimary },
  priorityText: { fontFamily: fonts.text, fontSize: fontSize.sm, fontWeight: "700", color: c.onError },
}));
