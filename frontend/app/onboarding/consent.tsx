import { JOURNEY } from "@/src/components/tree";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { SignatureValue, useSignaturePad } from "@/src/components/signature-pad";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type ConsentDoc = { version: string; text: string };

export default function ConsentScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [doc, setDoc] = useState<ConsentDoc | null>(null);
  const [loadError, setLoadError] = useState("");
  const [sig, setSig] = useState<SignatureValue>({ paths: [], width: 0, height: 0 });
  const [drawing, setDrawing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pad = useSignaturePad({ onChange: setSig, onDrawingChange: setDrawing, testID: "consent-signature-pad" });

  async function load() {
    setLoadError("");
    try {
      setDoc(await api<ConsentDoc>("/consent/current"));
    } catch (e: any) {
      setLoadError(e.message);
    }
  }

  useEffect(() => {
    // Senza profilo o con il consenso già firmato questa schermata non serve
    api<{ consent: unknown }>("/persons/me", { auth: true })
      .then((me) => (me.consent ? router.replace("/onboarding/done") : load()))
      .catch(() => router.replace("/"));
  }, []);

  async function submit() {
    if (!doc) return;
    setSaving(true);
    setError("");
    try {
      await api("/persons/me/consent", { method: "POST", auth: true, body: { version: doc.version, signature: sig } });
      router.replace("/onboarding/done");
    } catch (e: any) {
      setError(e.message);
      if (e.message.includes("aggiornato")) load();
    } finally {
      setSaving(false);
    }
  }

  const [title, ...paragraphs] = (doc?.text ?? "").split("\n\n");

  return (
    <View style={styles.root} testID="consent-screen">
      <TopBar growth={JOURNEY.onboarding} testID="consent-topbar" step={3} total={3} />
      {!doc ? (
        <View style={styles.center}>
          {loadError ? (
            <View style={{ gap: spacing.md, alignItems: "center" }}>
              <ErrorText testID="consent-load-error" message={loadError} />
              <PrimaryButton testID="consent-retry-button" label="Riprova" variant="ghost" onPress={load} />
            </View>
          ) : (
            <ActivityIndicator color={colors.brandPrimary} />
          )}
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.content} scrollEnabled={!drawing}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.version} testID="consent-version">
              Versione del testo {doc.version}
            </Text>
            <View style={styles.textCard} testID="consent-text">
              {paragraphs.map((p, i) => {
                const [head, ...rest] = p.split("\n");
                return rest.length ? (
                  <View key={i} style={{ gap: spacing.xs }}>
                    <Text style={styles.paraHead}>{head}</Text>
                    <Text style={styles.para}>{rest.join("\n")}</Text>
                  </View>
                ) : (
                  <Text key={i} style={styles.paraStrong}>
                    {p}
                  </Text>
                );
              })}
            </View>
            <View style={styles.sigHeader}>
              <Text style={styles.sigLabel}>Firma qui con il dito</Text>
              {sig.paths.length > 0 ? (
                <Pressable testID="consent-signature-clear" hitSlop={10} onPress={pad.clear}>
                  <Text style={styles.clear}>Cancella</Text>
                </Pressable>
              ) : null}
            </View>
            {pad.view}
            <Text style={styles.small}>Data, ora e versione del testo verranno salvate insieme alla firma.</Text>
            <ErrorText testID="consent-error" message={error} />
          </ScrollView>
          <Footer>
            <PrimaryButton
              testID="consent-accept-button"
              label="Accetto e firmo"
              disabled={sig.paths.length === 0}
              loading={saving}
              onPress={submit}
            />
          </Footer>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  version: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, letterSpacing: 0.5 },
  textCard: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  paraHead: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onSurface },
  para: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 21, color: c.onSurface },
  paraStrong: { fontFamily: fonts.display, fontSize: fontSize.lg, lineHeight: 24, color: c.onSurface },
  sigHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.md },
  sigLabel: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface },
  clear: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.brandPrimary, fontWeight: "600" },
  small: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, lineHeight: 18 },
}));
