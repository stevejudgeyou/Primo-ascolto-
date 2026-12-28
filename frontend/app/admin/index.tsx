// Step 11: il pannello di Stefano. Numeri, avvisi, approvazione degli psicologi.
// Per privacy qui non si vedono racconti, chat né dati delle persone.
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";

import { h1, h2 } from "@/src/a11y";
import { ApiError, api, setAdminToken } from "@/src/api";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { ErrorText, PrimaryButton } from "@/src/components/ui";
import { fmtDate } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Stats = {
  persons: number;
  stories: number;
  requests: { pending: number; accepted: number; declined: number; expired: number };
  psychologists: { pending: number; verified: number; active: number; psychotherapists_to_check: number };
  alerts: { kind: "priority_request" | "urgent_message"; psychologist: string; hours: number; since: string }[];
  alert_hours: number;
};
type Psy = {
  id: string;
  name: string;
  email: string;
  albo_number: string;
  albo_region: string;
  themes: string[];
  modes: string[];
  city: string | null;
  fee_eur: number;
  albo_verified: boolean;
  psychotherapist: boolean;
  psychotherapist_verified: boolean;
  verified_at: string | null;
  active: boolean;
  created_at: string;
  sponsor_until: string | null;
  offers_supervision: boolean;
  verified_as: { name: string; albo_number: string; albo_region: string } | null;
};

function AdminHome() {
  const styles = useScreenStyles();
  const own = useStyles();
  const { colors } = useTheme();
  const [stats, setStats] = useState<Stats | null>(null);
  const [tab, setTab] = useState<"pending" | "verified">("pending");
  const [list, setList] = useState<Psy[] | null>(null);
  const [codesLeft, setCodesLeft] = useState<number | null>(null);
  const [alboUrl, setAlboUrl] = useState("");
  const [sponsorPrice, setSponsorPrice] = useState(19);
  const [confirm, setConfirm] = useState<{ id: string; action: "verify" | "revoke" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const onError = useCallback(async (e: any) => {
    if (e instanceof ApiError && e.status === 401) {
      await setAdminToken(null);
      return router.replace("/admin/login");
    }
    setError(e.message);
  }, []);

  const load = useCallback(
    () =>
      Promise.all([
        api<Stats>("/admin/stats", { auth: "admin" }),
        api<{ psychologists: Psy[]; albo_url: string; sponsor_eur_month: number }>(`/admin/psychologists?status=${tab}`, { auth: "admin" }),
        api<{ recovery_codes_left: number }>("/admin/me", { auth: "admin" }),
      ])
        .then(([s, l, m]) => {
          setCodesLeft(m.recovery_codes_left);
          setStats(s);
          setList(l.psychologists);
          setAlboUrl(l.albo_url);
          setSponsorPrice(l.sponsor_eur_month);
          setError("");
        })
        .catch(onError),
    [tab, onError],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function act() {
    if (!confirm) return;
    setBusy(true);
    try {
      await api(`/admin/psychologists/${confirm.id}/${confirm.action}`, { method: "POST", auth: "admin" });
      setConfirm(null);
      await load();
    } catch (e) {
      await onError(e);
    } finally {
      setBusy(false);
    }
  }

  async function psychotherapist(id: string, confirmed: boolean) {
    setBusy(true);
    try {
      await api(`/admin/psychologists/${id}/psychotherapist`, { method: "POST", auth: "admin", body: { confirmed } });
      await load();
    } catch (e) {
      await onError(e);
    } finally {
      setBusy(false);
    }
  }

  // Step 13: sponsorizzazione (solo nell'area professionisti, decisione di Stefano)
  async function sponsor(id: string, on: boolean) {
    setBusy(true);
    try {
      await api(`/admin/psychologists/${id}/${on ? "sponsor" : "unsponsor"}`, { method: "POST", auth: "admin", body: on ? { months: 1 } : undefined });
      await load();
    } catch (e) {
      await onError(e);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await setAdminToken(null);
    router.replace("/admin/login");
  }

  if (!stats || !list) {
    return <LoadScreen testID="admin" error={error} />;
  }

  return (
    <View style={styles.root} testID="admin-screen">
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: spacing["3xl"] }]}>
        <Text style={styles.kicker}>PANNELLO</Text>
        <Text {...h1} style={styles.title}>AscoltaMente</Text>

        {stats.alerts.length ? (
          <View style={own.alert} testID="admin-alerts">
            <View style={own.alertHead}>
              <Feather name="alert-triangle" size={18} color={colors.onError} />
              <Text style={own.alertTitle}>Da controllare</Text>
            </View>
            {stats.alerts.map((a, i) => (
              <Text key={i} style={own.alertText} testID={`admin-alert-${i}`}>
                {a.kind === "priority_request"
                  ? `Richiesta con priorità senza risposta da ${a.hours} ore: ${a.psychologist}.`
                  : `Messaggio urgente non letto da ${a.hours} ore: ${a.psychologist}.`}
              </Text>
            ))}
            <Text style={own.alertSmall}>
              Qui non vedi i contenuti. Puoi contattare lo psicologo per sollecitarlo.
            </Text>
          </View>
        ) : (
          <View style={own.ok} testID="admin-no-alerts">
            <Feather name="check-circle" size={18} color={colors.onBrandTertiary} />
            <Text style={own.okText}>Nessuna priorità senza risposta da più di {stats.alert_hours} ore.</Text>
          </View>
        )}

        {codesLeft !== null && codesLeft < 3 ? (
          <Pressable testID="admin-few-codes" accessibilityRole="button" onPress={() => router.push("/admin/security")} style={own.ok}>
            <Feather name="key" size={18} color={colors.onBrandTertiary} />
            <Text style={own.okText}>
              {codesLeft === 0 ? "Hai finito i codici di riserva." : codesLeft === 1 ? "Ti resta 1 codice di riserva." : `Ti restano ${codesLeft} codici di riserva.`} Tocca qui per crearne di nuovi.
            </Text>
          </Pressable>
        ) : null}

        <View style={own.grid}>
          <Stat label="Persone" value={stats.persons} />
          <Stat label="Racconti inviati" value={stats.stories} />
          <Stat label="Richieste in attesa" value={stats.requests.pending} />
          <Stat label="Accettate" value={stats.requests.accepted} />
          <Stat label="Rifiutate" value={stats.requests.declined} />
          <Stat label="Scadute (48 ore)" value={stats.requests.expired} />
          <Stat label="Psicologi da verificare" value={stats.psychologists.pending} highlight={stats.psychologists.pending > 0} />
          <Stat label="Psicoterapeuti da verificare" value={stats.psychologists.psychotherapists_to_check} highlight={stats.psychologists.psychotherapists_to_check > 0} />
          <Stat label="Psicologi attivi" value={stats.psychologists.active} />
        </View>

        <Text {...h2} style={own.section}>Psicologi</Text>
        <View style={own.tabs}>
          {(["pending", "verified"] as const).map((t) => (
            <Pressable
              key={t}
              testID={`admin-tab-${t}`} accessibilityRole="tab" aria-selected={tab === t}
              onPress={() => {
                setTab(t);
                setConfirm(null);
              }}
              style={[own.tab, tab === t && own.tabOn]}
            >
              <Text style={[own.tabText, tab === t && own.tabTextOn]}>{t === "pending" ? "Da verificare" : "Verificati"}</Text>
            </Pressable>
          ))}
        </View>
        {tab === "pending" ? (
          <Text style={own.small}>
            Prima di approvare, cerca nome e numero d&apos;iscrizione sull&apos;Albo dell&apos;Ordine indicato.{" "}
            <Text style={own.link} onPress={() => Linking.openURL(alboUrl)}>
              Sito dell&apos;Ordine nazionale
            </Text>
          </Text>
        ) : null}
        {list.length === 0 ? <Text style={own.small}>{tab === "pending" ? "Nessuno da verificare." : "Nessuno psicologo verificato."}</Text> : null}
        {list.map((p, i) => (
          <View key={p.id} style={own.card} testID={`admin-psy-${i}`}>
            <Text style={own.name}>{p.name}</Text>
            <Text style={own.meta}>
              Albo {p.albo_region} n. {p.albo_number}
            </Text>
            <Text style={own.meta}>{p.email}</Text>
            {p.verified_as ? (
              <Text style={own.small} testID={`admin-psy-${i}-verified-as`}>
                Da ricontrollare: era verificato come {p.verified_as.name}, Albo {p.verified_as.albo_region} n. {p.verified_as.albo_number}.
              </Text>
            ) : null}
            <Text style={own.meta}>
              {p.modes.join(" e ")}
              {p.city ? ` · ${p.city}` : ""} · {p.fee_eur} € · {p.themes.length} temi
            </Text>
            <Text style={own.meta}>
              {p.albo_verified ? `Verificato ${fmtDate(p.verified_at)}${p.active ? "" : " · in pausa"}` : `Iscritto ${fmtDate(p.created_at)}`}
            </Text>
            {p.psychotherapist && p.psychotherapist_verified ? <Text style={own.meta}>Psicoterapeuta, verificato sull&apos;Albo</Text> : null}
            {p.psychotherapist && !p.psychotherapist_verified ? (
              <View style={own.sponsorBox} testID={`admin-psy-${i}-psychotherapist-box`}>
                <Text style={own.small}>
                  Dice di essere psicoterapeuta: controlla l&apos;annotazione sull&apos;Albo. Le persone lo vedono solo dopo la tua conferma.
                </Text>
                <View style={{ flexDirection: "row", gap: spacing.sm }}>
                  <Pressable testID={`admin-psy-${i}-psychotherapist-yes`} accessibilityRole="button" disabled={busy} onPress={() => psychotherapist(p.id, true)} style={own.smallBtn}>
                    <Text style={own.smallBtnText}>Ho controllato: sì</Text>
                  </Pressable>
                  <Pressable testID={`admin-psy-${i}-psychotherapist-no`} accessibilityRole="button" disabled={busy} onPress={() => psychotherapist(p.id, false)} style={own.smallBtn}>
                    <Text style={own.smallBtnText}>Non risulta</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            {confirm?.id === p.id ? (
              <View style={{ gap: spacing.sm }}>
                <Text style={own.small}>
                  {confirm.action === "verify"
                    ? "Confermi di aver controllato l'iscrizione all'Albo? Da adesso potrà essere proposto alle persone."
                    : "Confermi? Non verrà più proposto alle persone e non vedrà più le richieste."}
                </Text>
                <PrimaryButton testID={`admin-psy-${i}-confirm`} label="Sì, confermo" loading={busy} onPress={act} />
                <PrimaryButton testID={`admin-psy-${i}-cancel`} label="Annulla" variant="ghost" onPress={() => setConfirm(null)} />
              </View>
            ) : (
              <PrimaryButton
                testID={`admin-psy-${i}-${p.albo_verified ? "revoke" : "verify"}`}
                label={p.albo_verified ? "Revoca la verifica" : "Ho controllato: approva"}
                variant={p.albo_verified ? "ghost" : "primary"}
                onPress={() => setConfirm({ id: p.id, action: p.albo_verified ? "revoke" : "verify" })}
              />
            )}
            {p.albo_verified ? (
              <View style={own.sponsorBox} testID={`admin-psy-${i}-sponsor-box`}>
                <Text style={own.meta}>
                  {p.sponsor_until && new Date(p.sponsor_until) > new Date()
                    ? `Sponsorizzato fino al ${fmtDate(p.sponsor_until)}`
                    : "Non sponsorizzato"}
                  {p.offers_supervision ? "" : " · non offre supervisione, quindi non compare nell'elenco"}
                </Text>
                <View style={{ flexDirection: "row", gap: spacing.sm }}>
                  <Pressable testID={`admin-psy-${i}-sponsor`} accessibilityRole="button" disabled={busy} onPress={() => sponsor(p.id, true)} style={own.smallBtn}>
                    <Text style={own.smallBtnText}>+1 mese ({sponsorPrice} €)</Text>
                  </Pressable>
                  {p.sponsor_until ? (
                    <Pressable testID={`admin-psy-${i}-unsponsor`} accessibilityRole="button" disabled={busy} onPress={() => sponsor(p.id, false)} style={own.smallBtn}>
                      <Text style={own.smallBtnText}>Togli</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>
        ))}
        <ErrorText testID="admin-error" message={error} />
        <Pressable testID="admin-security-button" accessibilityRole="button" onPress={() => router.push("/admin/security")} style={styles.link}>
          <Text style={styles.linkText}>Telefono e codici di riserva</Text>
        </Pressable>
        <Pressable testID="admin-logout-button" accessibilityRole="button" onPress={logout} style={styles.link}>
          <Text style={styles.linkText}>Esci</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  const own = useStyles();
  return (
    <View style={[own.stat, highlight && own.statHi]}>
      <Text style={own.statValue}>{value}</Text>
      <Text style={own.statLabel}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  alert: { padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.error, gap: spacing.xs },
  alertHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  alertTitle: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onError },
  alertText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onError },
  alertSmall: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.onError, opacity: 0.9, marginTop: spacing.xs },
  ok: { flexDirection: "row", gap: spacing.sm, alignItems: "center", padding: spacing.md, borderRadius: radius.md, backgroundColor: c.brandTertiary },
  okText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, color: c.onBrandTertiary },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  stat: { width: "48%", flexGrow: 1, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  statHi: { borderColor: c.brandPrimary, borderWidth: 2 },
  statValue: { fontFamily: fonts.display, fontSize: 28, color: c.onSurface },
  statLabel: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  section: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface, marginTop: spacing.lg },
  tabs: { flexDirection: "row", gap: spacing.sm },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.md, borderWidth: 1, borderColor: c.borderControl },
  tabOn: { backgroundColor: c.brandTertiary, borderColor: c.brandPrimary },
  tabText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.onSurface },
  tabTextOn: { fontWeight: "700", color: c.onBrandTertiary },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  link: { color: c.brandPrimary, textDecorationLine: "underline" },
  card: { padding: spacing.lg, gap: 4, borderRadius: radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
  name: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface },
  meta: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  sponsorBox: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: c.border },
  smallBtn: { paddingHorizontal: spacing.md, minHeight: 44, justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: c.borderStrong },
  smallBtnText: { fontFamily: fonts.text, fontSize: fontSize.sm, fontWeight: "600", color: c.onSurface },
}));

export default retryable(AdminHome);
