// Il codice per rientrare da un altro telefono. Si vede una volta sola: il server ne conserva solo un'impronta.
import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fmtDay } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function RecoveryCode() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [createdAt, setCreatedAt] = useState<string | null | undefined>(undefined); // undefined = sto caricando
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ recovery_code_at: string | null }>("/persons/me", { auth: true })
      .then((me) => setCreatedAt(me.recovery_code_at))
      .catch(() => router.replace("/"));
  }, []);

  async function create() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ code: string; created_at: string }>("/persons/me/recovery-code", { method: "POST", auth: true });
      setCode(r.code);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  if (createdAt === undefined) {
    return (
      <View style={[styles.root, { alignItems: "center", justifyContent: "center" }]}>
        <ActivityIndicator color={colors.brandPrimary} />
      </View>
    );
  }

  return (
    <View style={styles.root} testID="recovery-screen">
      <TopBar testID="recovery-topbar" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text {...h1} style={styles.title}>{code ? "Conserva questo codice" : "Codice per cambiare telefono"}</Text>
        {code ? (
          <>
            <View style={styles.codeBox} aria-live="polite">
              {/* Su due righe pari, così si copia a mano senza sbagliare */}
              <Text selectable style={styles.code} testID="recovery-code">
                {`${code.slice(0, 9)}\n${code.slice(10)}`}
              </Text>
            </View>
            <Text style={styles.body}>Scrivilo su carta o salvalo in un posto tuo. Quando chiudi questa pagina non potremo mostrartelo di nuovo.</Text>
          </>
        ) : (
          <>
            <Text style={styles.body}>
              Per entrare non usiamo email e password: adesso puoi farlo solo da questo dispositivo. Con un codice ritrovi il racconto e la
              chat anche da un altro telefono.
            </Text>
            {createdAt ? (
              <Text style={styles.body} testID="recovery-existing">
                Hai già creato un codice il {fmtDay(createdAt)}. Se non lo trovi puoi crearne uno nuovo: quello vecchio non funzionerà più.
              </Text>
            ) : (
              <Text style={styles.body}>Non è obbligatorio. Se perdi sia il telefono sia il codice, non potremo farti rientrare.</Text>
            )}
          </>
        )}
        <View style={styles.warn} testID="recovery-warning">
          <Feather name="alert-circle" size={20} color={colors.onWarm} />
          <Text style={styles.warnText}>
            Chi ha questo codice può leggere il tuo racconto e la chat. Se qualcuno controlla le tue cose, tienilo dove non può trovarlo,
            oppure non crearlo.
          </Text>
        </View>
        <ErrorText testID="recovery-error" message={error} />
      </ScrollView>
      <Footer emergencyID="recovery-emergency-112">
        {code ? (
          <PrimaryButton testID="recovery-done-button" label="L'ho conservato" onPress={back} />
        ) : (
          <>
            <PrimaryButton testID="recovery-create-button" label={createdAt ? "Crea un codice nuovo" : "Crea il codice"} loading={busy} onPress={create} />
            <PrimaryButton testID="recovery-skip-button" label="Non ora" variant="ghost" onPress={back} />
          </>
        )}
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.lg },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  codeBox: { padding: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
  code: { fontFamily: fonts.text, fontSize: 24, lineHeight: 34, fontWeight: "700", letterSpacing: 1, textAlign: "center", color: c.onSurface },
  warn: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.warm },
  warnText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
}));
