import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

import { h1, h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { isSigned, NO_SIGNATURE, SignatureField } from "@/src/components/signature-field";
import { SignatureValue } from "@/src/components/signature-pad";
import { Spot, useMissing } from "@/src/components/missing";
import { ErrorText, Footer, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type ConsentDoc = { version: string; text: string };

export default function ConsentScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [doc, setDoc] = useState<ConsentDoc | null>(null);
  const [loadError, setLoadError] = useState("");
  const [sig, setSig] = useState<SignatureValue>(NO_SIGNATURE);
  const [alias, setAlias] = useState<string>();
  const [drawing, setDrawing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const missing = useMissing(isSigned(sig) ? [] : [["signature", "Manca la firma: disegnala nel riquadro oppure firma scrivendo il nome."]]);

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
    api<{ alias: string; consent: unknown }>("/persons/me", { auth: true })
      .then((me) => {
        if (me.consent) return router.replace("/onboarding/done");
        setAlias(me.alias);
        return load();
      })
      .catch(() => router.replace("/"));
  }, []);

  function changeSig(v: SignatureValue) {
    setSig(v);
    setError("");
  }

  async function submit() {
    if (!doc || !missing.check()) return;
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
      <TopBar progress={PROGRESS.consent} testID="consent-topbar" />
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
          <ScrollView {...missing.scroll} contentContainerStyle={styles.content} scrollEnabled={!drawing}>
            <Text {...h1} style={styles.title}>{title}</Text>
            <Text style={styles.version} testID="consent-version">
              Versione del testo {doc.version}
            </Text>
            <View style={styles.textCard} testID="consent-text">
              {paragraphs.map((p, i) => {
                const [head, ...rest] = p.split("\n");
                return rest.length ? (
                  <View key={i} style={{ gap: spacing.xs }}>
                    <Text {...h2} style={styles.paraHead}>{head}</Text>
                    <Text style={styles.para}>{rest.join("\n")}</Text>
                  </View>
                ) : (
                  <Text key={i} style={styles.paraStrong}>
                    {p}
                  </Text>
                );
              })}
            </View>
            <Spot missing={missing} id="signature">
              <SignatureField testID="consent-signature" value={sig} onChange={changeSig} onDrawingChange={setDrawing} signer={alias} />
            </Spot>
            <ErrorText testID="consent-error" message={error} />
            <Text style={styles.small}>Data, ora e versione del testo verranno salvate insieme alla firma.</Text>
          </ScrollView>
          <Footer emergencyID="consent-emergency-112">
            <PrimaryButton
              testID="consent-accept-button"
              label="Accetto e firmo"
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
  small: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, lineHeight: 18 },
}));
