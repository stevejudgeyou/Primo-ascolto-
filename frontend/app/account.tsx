// Step 12: "Il mio account". I miei dati e la cancellazione dell'account in qualsiasi momento.
import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { h1, h2 } from "@/src/a11y";
import { api, setPersonToken } from "@/src/api";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { StorySession, fmtDay } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function AccountScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [session, setSession] = useState<StorySession | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<StorySession | null>("/sessions/current", { auth: true })
      .then(setSession)
      .catch(() => router.replace("/"));
  }, []);

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api("/persons/me/delete", { method: "POST", auth: true, body: { confirm: true } });
      await setPersonToken(null);
      if (router.canDismiss()) router.dismissAll();
      router.replace("/");
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }

  const audio = session?.audio;
  return (
    <View style={styles.root} testID="account-screen">
      <TopBar testID="account-topbar" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text {...h1} style={styles.title}>Il mio account</Text>

        <Pressable testID="account-identity-link" onPress={() => router.push("/story/identity")} style={styles.row} accessibilityRole="link">
          <Feather name="user" size={20} color={colors.onBrandTertiary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>I miei dati</Text>
            <Text style={styles.small}>Nome, codice fiscale e indirizzo per lo psicologo e la fattura.</Text>
          </View>
          <Feather name="chevron-right" size={20} color={colors.muted} />
        </Pressable>

        <Pressable testID="account-recovery-link" onPress={() => router.push("/recovery")} style={styles.row} accessibilityRole="link">
          <Feather name="key" size={20} color={colors.onBrandTertiary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Codice per cambiare telefono</Text>
            <Text style={styles.small}>Ti serve per ritrovare racconto e chat se cambi o perdi il telefono.</Text>
          </View>
          <Feather name="chevron-right" size={20} color={colors.muted} />
        </Pressable>

        <View style={styles.box} testID="account-retention">
          <Text {...h2} style={styles.rowTitle}>Cosa conserviamo e per quanto</Text>
          <Text style={styles.small}>
            • La registrazione audio la cancelliamo appena confermi il testo.
            {audio?.deleted_at ? ` La tua è stata cancellata il ${fmtDay(audio.deleted_at)}.` : ""}
          </Text>
          <Text style={styles.small}>
            • Se nessuno psicologo accetta entro 30 giorni, cancelliamo racconto, analisi e richieste.
            {session?.delete_at ? ` Per te: il ${fmtDay(session.delete_at)}.` : ""}
          </Text>
          <Text style={styles.small}>• Se uno psicologo accetta, racconto, chat e incontri restano finché non cancelli il tuo account.</Text>
          <Text style={styles.small}>• Il tuo account resta anche dopo: puoi raccontare di nuovo quando vuoi. Se però non apri l&apos;app per 12 mesi, cancelliamo anche quello. Ogni volta che la apri, i 12 mesi ripartono.</Text>
          <Text style={styles.small}>• Se uno psicologo ti ha accettato, dopo 12 mesi l&apos;account resta, ma per rientrare ti serve il codice.</Text>
          <Text style={styles.small}>• I tuoi dati personali sono cifrati e li vede solo lo psicologo a cui li condividi.</Text>
        </View>

        <View style={styles.danger} testID="account-delete-box">
          <Text {...h2} style={styles.rowTitle}>Cancella il mio account</Text>
          <Text style={styles.small}>
            Cancelliamo subito e per sempre il racconto, l&apos;analisi, la chat e i tuoi dati personali. Non si può annullare.
            Se hai un incontro in programma, viene annullato. Lo psicologo che hai scelto non vedrà più la tua richiesta né la chat. Resta solo il
            suo consenso informato, se l&apos;hai firmato: può scaricarlo per 30 giorni, perché è un documento che deve conservare. Contiene il tuo nome e i tuoi dati. Poi lo cancelliamo dall&apos;app.
          </Text>
          {confirming ? (
            <View style={{ gap: spacing.sm }}>
              <Text style={styles.strong}>Vuoi davvero procedere? Non potremo recuperare nulla.</Text>
              <PrimaryButton testID="account-delete-confirm-button" label="Sì, cancella il mio account" loading={busy} onPress={remove} />
              <PrimaryButton testID="account-delete-cancel-button" label="No, torna indietro" variant="ghost" onPress={() => setConfirming(false)} />
            </View>
          ) : (
            <PrimaryButton testID="account-delete-button" label="Cancella il mio account" variant="ghost" onPress={() => setConfirming(true)} />
          )}
          <ErrorText testID="account-error" message={error} />
        </View>
      </ScrollView>
      <Footer emergencyID="account-emergency-112" />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing["2xl"], gap: spacing.lg },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  strong: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onSurface },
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
  rowTitle: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  box: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.surfaceSecondary },
  danger: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.error },
}));
