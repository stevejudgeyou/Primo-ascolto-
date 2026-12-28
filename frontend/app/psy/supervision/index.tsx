// Step 13: supervisione tra professionisti. Le mie richieste e l'elenco di chi offre supervisione.
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { h1, h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { ErrorText, TopBar } from "@/src/components/ui";
import { fmtDate } from "@/src/story";
import { Group, STATUS_LABEL, SupRequest, Supervisor, handlePsyError, modesLabel } from "@/src/supervision";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Lists = { received: SupRequest[]; sent: SupRequest[] };

export default function SupervisionHome() {
  const styles = useScreenStyles();
  const own = useStyles();
  const { colors } = useTheme();
  const [lists, setLists] = useState<Lists | null>(null);
  const [sups, setSups] = useState<Supervisor[] | null>(null);
  const [fee, setFee] = useState(20);
  const [theme, setTheme] = useState<string | null>(null);
  const [themes, setThemes] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [groups, setGroups] = useState<{ upcoming: Group[]; mine: Group[]; platform_fee_eur: number } | null>(null);

  const load = useCallback(
    () =>
      Promise.all([
        api<Lists>("/psy/supervision/requests", { auth: "psy" }),
        api<{ supervisors: Supervisor[]; themes: string[]; platform_fee_eur: number }>(
          `/psy/supervisors${theme ? `?theme=${encodeURIComponent(theme)}` : ""}`,
          { auth: "psy" },
        ),
        api<{ upcoming: Group[]; mine: Group[]; platform_fee_eur: number }>("/psy/supervision/groups", { auth: "psy" }),
      ])
        .then(([l, s, g]) => {
          setGroups(g);
          setLists(l);
          setSups(s.supervisors);
          setThemes(s.themes);
          setFee(s.platform_fee_eur);
          setError("");
        })
        .catch((e) => handlePsyError(e, setError)),
    [theme],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const open = [...(lists?.received ?? []), ...(lists?.sent ?? [])];
  return (
    <View style={styles.root} testID="sup-home-screen">
      <TopBar testID="sup-home-topbar" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.kicker}>AREA PSICOLOGI</Text>
        <Text {...h1} style={styles.title}>Supervisione tra colleghi</Text>
        <Text style={styles.body}>
          Chiedi una supervisione a un collega verificato sull&apos;Albo, o offrila tu. Non inserire mai dati che rendono riconoscibile il
          paziente.
        </Text>
        <Pressable testID="sup-offer-link" onPress={() => router.push("/psy/supervision/offer")} style={own.offer} accessibilityRole="button">
          <Feather name="award" size={20} color={colors.onBrandTertiary} />
          <View style={{ flex: 1 }}>
            <Text style={own.offerTitle}>Offro supervisione</Text>
            <Text style={own.meta}>Attiva il tuo profilo da supervisore</Text>
          </View>
          <Feather name="chevron-right" size={20} color={colors.muted} />
        </Pressable>

        {!lists || !sups ? (
          error ? <ErrorText testID="sup-home-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />
        ) : (
          <>
            {open.length ? (
              <>
                <Text {...h2} style={own.section}>Le mie richieste</Text>
                {open.map((r, i) => (
                  <RequestRow key={r.id} r={r} testID={`sup-request-${i}`} />
                ))}
              </>
            ) : null}

            <Text {...h2} style={own.section}>Trova un supervisore</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs }}>
              {[null, ...themes].map((t) => (
                <Pressable
                  key={t ?? "tutti"}
                  testID={`sup-theme-${(t ?? "tutti").replace(/[\s']+/g, "-")}`} accessibilityRole="radio" aria-checked={theme === t}
                  onPress={() => setTheme(t)}
                  style={[own.chip, theme === t && own.chipOn]}
                >
                  <Text style={[own.chipText, theme === t && own.chipTextOn]}>{t ?? "Tutti i temi"}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {sups.length === 0 ? (
              <View style={own.empty} testID="sup-empty">
                <Text style={own.meta}>Per ora nessun collega offre supervisione su questo tema.</Text>
              </View>
            ) : (
              sups.map((s, i) => (
                <Pressable
                  key={s.id}
                  testID={`sup-supervisor-${i}`}
                  onPress={() => router.push({ pathname: "/psy/supervision/ask/[id]", params: { id: s.id } })}
                  style={own.row}
                  accessibilityRole="button"
                >
                  <View style={{ flex: 1, gap: 4 }}>
                    {s.sponsored ? (
                      <View style={own.sponsor} testID={`sup-supervisor-${i}-sponsored`}>
                        <Text style={own.sponsorText}>Sponsorizzato</Text>
                      </View>
                    ) : null}
                    <Text style={own.name}>{s.name}</Text>
                    <Text style={own.meta}>{s.approach}</Text>
                    <Text style={own.meta}>{s.themes.join(", ")}</Text>
                    <Text style={own.meta}>
                      {modesLabel(s.modes, s.city)} · {s.fee_eur} €
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={20} color={colors.muted} />
                </Pressable>
              ))
            )}
            <Text {...h2} style={own.section}>Supervisione di gruppo</Text>
            {groups?.mine.map((g, i) => (
              <GroupRow key={g.id} g={g} testID={`sup-mygroup-${i}`} />
            ))}
            {groups?.upcoming.map((g, i) => (
              <GroupRow key={g.id} g={g} testID={`sup-group-${i}`} />
            ))}
            {groups && !groups.mine.length && !groups.upcoming.length ? (
              <View style={own.empty}>
                <Text style={own.meta}>Per ora non ci sono gruppi in programma.</Text>
              </View>
            ) : null}
            <Pressable testID="sup-group-new-link" accessibilityRole="link" onPress={() => router.push("/psy/supervision/group/new")} style={own.newGroup}>
              <Feather name="plus" size={18} color={colors.brandPrimary} />
              <Text style={own.newGroupText}>Conduci un gruppo</Text>
            </Pressable>
            <Text style={own.hint}>
              Ai gruppi si aggiunge una quota del servizio di {groups?.platform_fee_eur ?? 6} € a partecipante.
            </Text>
            <Text style={own.hint}>
              A ogni supervisione si aggiunge la quota del servizio di {fee} € (IVA inclusa), a carico di chi la chiede. I pagamenti in app
              arriveranno presto: per ora la quota è solo indicata.
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function GroupRow({ g, testID }: { g: Group; testID: string }) {
  const own = useStyles();
  const { colors } = useTheme();
  const state =
    g.status === "cancelled"
      ? "Annullato"
      : g.role === "leader"
        ? `Lo conduci tu · ${g.max_participants - g.spots_left} iscritti`
        : g.role === "participant"
          ? "Partecipi"
          : g.spots_left > 0
            ? `${g.spots_left} ${g.spots_left === 1 ? "posto libero" : "posti liberi"}`
            : "Completo";
  return (
    <Pressable
      testID={testID}
      onPress={() => router.push({ pathname: "/psy/supervision/group/[id]", params: { id: g.id } })}
      style={[own.row, g.role && own.rowTodo]}
      accessibilityRole="button"
    >
      <View style={{ flex: 1, gap: 4 }}>
        <View style={own.rowHead}>
          <Text style={own.name}>{g.title}</Text>
          {g.unread ? (
            <View style={own.badge} testID={`${testID}-unread`}>
              <Text style={own.badgeText}>{g.unread === 1 ? "1 nuovo" : `${g.unread} nuovi`}</Text>
            </View>
          ) : null}
        </View>
        <Text style={own.meta}>
          {fmtDate(g.starts_at)} · {g.mode === "online" ? "online" : `di persona a ${g.city}`}
        </Text>
        <Text style={own.meta}>
          Con {g.supervisor_name} · {g.fee_eur} € a partecipante
        </Text>
        <Text style={[own.meta, { color: colors.onSurface, fontWeight: "600" }]}>{state}</Text>
      </View>
      <Feather name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

function RequestRow({ r, testID }: { r: SupRequest; testID: string }) {
  const own = useStyles();
  const { colors } = useTheme();
  const todo = r.role === "supervisor" && r.status === "pending";
  return (
    <Pressable
      testID={testID}
      onPress={() => router.push({ pathname: "/psy/supervision/[id]", params: { id: r.id } })}
      style={[own.row, todo && own.rowTodo]}
      accessibilityRole="button"
    >
      <View style={{ flex: 1, gap: 4 }}>
        <View style={own.rowHead}>
          <Text style={own.name}>{r.other_name}</Text>
          {r.unread ? (
            <View style={own.badge} testID={`${testID}-unread`}>
              <Text style={own.badgeText}>{r.unread === 1 ? "1 nuovo" : `${r.unread} nuovi`}</Text>
            </View>
          ) : null}
        </View>
        <Text style={own.meta}>{r.role === "supervisor" ? "Ti chiede una supervisione" : "Hai chiesto una supervisione"}</Text>
        <Text style={[own.meta, todo && { color: colors.onSurface, fontWeight: "700" }]}>
          {todo ? "Da rispondere entro 48 ore" : STATUS_LABEL[r.status]}
        </Text>
      </View>
      <Feather name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  section: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface, marginTop: spacing.md },
  offer: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.brandTertiary },
  offerTitle: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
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
  rowTodo: { borderColor: c.brandPrimary, borderWidth: 2 },
  rowHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  name: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  meta: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  hint: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 20, color: c.muted },
  empty: { padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.surfaceTertiary },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.brandPrimary },
  badgeText: { fontFamily: fonts.text, fontSize: fontSize.sm, fontWeight: "700", color: c.onBrandPrimary },
  sponsor: { alignSelf: "flex-start", paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.surfaceTertiary },
  sponsorText: { fontFamily: fonts.text, fontSize: fontSize.sm, fontWeight: "700", color: c.muted },
  newGroup: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, minHeight: 48 },
  newGroupText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
  chip: { paddingHorizontal: spacing.md, minHeight: 44, justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: c.borderControl },
  chipOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.onSurface },
  chipTextOn: { color: c.onBrandPrimary, fontWeight: "700" },
}));
