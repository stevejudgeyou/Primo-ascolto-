// Il consenso informato dello psicologo, già compilato dall'app: la persona legge, sceglie sulla Tessera Sanitaria e firma.
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { ClinicalConsent, ConsentParagraphs, formatDate, openPdf } from "@/src/components/clinical-consent";
import { SignatureValue, useSignaturePad } from "@/src/components/signature-pad";
import { usePanelTree } from "@/src/components/desktop";
import { JOURNEY } from "@/src/components/tree";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function ClinicalConsentScreen() {
  usePanelTree(JOURNEY.accepted, true);
  const styles = useStyles();
  const { colors } = useTheme();
  const [sid, setSid] = useState<string | null>(null);
  const [cc, setCc] = useState<ClinicalConsent | null>(null);
  const [sts, setSts] = useState(false);
  const [sig, setSig] = useState<SignatureValue>({ paths: [], width: 0, height: 0 });
  const [drawing, setDrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pad = useSignaturePad({ onChange: setSig, onDrawingChange: setDrawing, testID: "cc-signature-pad" });

  const load = useCallback(async () => {
    const s = await api<StorySession | null>("/sessions/current", { auth: true });
    if (!s || s.match?.status !== "accepted") return router.replace("/story/chat");
    setSid(s.id);
    setCc(await api<ClinicalConsent>(`/sessions/${s.id}/clinical-consent`, { auth: true }));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch((e) => setError(e.message));
    }, [load]),
  );

  async function sign() {
    if (!sid || !cc) return;
    setBusy(true);
    setError("");
    try {
      await api(`/sessions/${sid}/clinical-consent/sign`, {
        method: "POST",
        auth: true,
        body: { text_sha256: cc.text_sha256, signature: sig, sts_opposition: sts },
      });
      await load();
    } catch (e: any) {
      setError(e.message);
      if (e.message.includes("aggiornato")) load();
    } finally {
      setBusy(false);
    }
  }

  async function pdf() {
    if (!sid) return;
    setError("");
    try {
      const r = await api<{ path: string }>(`/sessions/${sid}/clinical-consent/pdf-link`, { method: "POST", auth: true });
      await openPdf(r.path);
    } catch (e: any) {
      setError(e.message);
    }
  }

  if (!cc || !cc.text) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? (
          <ErrorText testID="cc-load-error" message={error} />
        ) : cc ? (
          <Text style={styles.body}>Lo psicologo non ti ha ancora mandato il consenso.</Text>
        ) : (
          <ActivityIndicator color={colors.brandPrimary} />
        )}
      </View>
    );
  }

  const signed = cc.status === "signed" || cc.status === "discussed";
  return (
    <View style={styles.root} testID="cc-screen">
      <TopBar testID="cc-topbar" />
      <ScrollView contentContainerStyle={styles.content} scrollEnabled={!drawing}>
        <Text style={styles.title}>Consenso informato</Text>
        <Text style={styles.body}>
          {signed
            ? `Hai firmato il ${formatDate(cc.signed_at)}. Puoi scaricarne una copia quando vuoi.`
            : "Lo ha preparato il tuo psicologo e l'app lo ha già compilato con i tuoi dati. Leggilo con calma: se qualcosa non ti è chiaro, chiedi in chat o al primo colloquio prima di firmare."}
        </Text>
        <ConsentParagraphs text={cc.text} testID="cc-text" />

        {signed ? (
          <Text style={styles.small} testID="cc-sts-choice">
            {cc.sts_opposition
              ? "Hai scelto di opporti all'invio delle fatture al Sistema Tessera Sanitaria."
              : "Non ti sei opposto o opposta all'invio delle fatture al Sistema Tessera Sanitaria."}
          </Text>
        ) : (
          <>
            <Pressable
              testID="cc-sts-checkbox"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: sts }}
              onPress={() => setSts((v) => !v)}
              style={styles.check}
            >
              <View style={[styles.box, sts && styles.boxOn]}>{sts ? <Feather name="check" size={14} color={colors.onBrandPrimary} /> : null}</View>
              <Text style={styles.checkText}>
                Mi oppongo all&apos;invio delle fatture al Sistema Tessera Sanitaria (facoltativo: così non compaiono nella
                dichiarazione precompilata).
              </Text>
            </Pressable>
            <View style={styles.sigHeader}>
              <Text style={styles.sigLabel}>Firma qui con il dito</Text>
              {sig.paths.length > 0 ? (
                <Pressable testID="cc-signature-clear" hitSlop={10} onPress={pad.clear}>
                  <Text style={styles.clear}>Cancella</Text>
                </Pressable>
              ) : null}
            </View>
            {pad.view}
            <Text style={styles.small}>Data, ora e versione del modulo verranno salvate insieme alla firma.</Text>
          </>
        )}
        <ErrorText testID="cc-error" message={error} />
      </ScrollView>
      <Footer emergencyID="cc-emergency-112">
        {signed ? (
          <View style={{ gap: spacing.sm }}>
            <PrimaryButton testID="cc-pdf-button" label="Scarica la copia in PDF" onPress={pdf} />
            <PrimaryButton testID="cc-back-button" label="Torna alla chat" variant="ghost" onPress={() => router.replace("/story/chat")} />
          </View>
        ) : (
          <PrimaryButton testID="cc-sign-button" label="Ho letto, firmo" disabled={sig.paths.length === 0} loading={busy} onPress={sign} />
        )}
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 21, color: c.muted },
  small: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, lineHeight: 18 },
  check: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, marginTop: spacing.sm },
  box: {
    width: 22,
    height: 22,
    marginTop: 1,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: c.borderStrong,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.surfaceSecondary,
  },
  boxOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  checkText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  sigHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.md },
  sigLabel: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface },
  clear: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.brandPrimary, fontWeight: "600" },
}));
