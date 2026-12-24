// Invito ad attivare le notifiche. Il permesso si chiede solo dopo il tocco sul pulsante,
// mai all'improvviso. Se le notifiche sono già attive non mostra nulla.
import Feather from "@react-native-vector-icons/feather";
import { useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";

import { h2 } from "@/src/a11y";
import { PrimaryButton } from "@/src/components/ui";
import { enablePush, PushKind, PushStatus, pushStatus, refreshPush } from "@/src/notifications";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const TEXT: Record<PushKind, { title: string; body: string }> = {
  person: {
    title: "Vuoi un avviso quando c'è una risposta?",
    body: "La notifica dice solo \"Hai un aggiornamento\" o \"Hai un nuovo messaggio\": mai il contenuto, né il nome dello psicologo.",
  },
  psy: {
    title: "Attiva gli avvisi sul telefono",
    body: "Ti avvisiamo quando arriva una nuova richiesta o un messaggio. Per riservatezza la notifica non contiene mai il testo.",
  },
};

export function NotifyCard({ kind, testID }: { kind: PushKind; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    pushStatus()
      .then((st) => {
        setStatus(st);
        if (st === "granted") refreshPush(kind);
      })
      .catch(() => setStatus("unsupported"));
  }, [kind]);

  if (!status || status === "unsupported" || status === "granted") return null;

  async function turnOn() {
    setBusy(true);
    setError(false);
    try {
      setStatus(await enablePush(kind));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const t = TEXT[kind];
  return (
    <View style={styles.box} testID={testID}>
      <View style={styles.row}>
        <Feather name="bell" size={18} color={colors.brandPrimary} />
        <Text {...h2} style={styles.title}>{t.title}</Text>
      </View>
      <Text style={styles.body}>{t.body}</Text>
      {status === "denied" ? (
        <Pressable testID={`${testID}-settings`} onPress={() => Linking.openSettings()} accessibilityRole="link">
          <Text style={styles.link}>Le notifiche sono spente: puoi attivarle dalle impostazioni del telefono.</Text>
        </Pressable>
      ) : (
        <PrimaryButton testID={`${testID}-button`} label="Attiva gli avvisi" variant="ghost" loading={busy} onPress={turnOn} />
      )}
      {error ? <Text style={styles.body}>Non è stato possibile attivarli ora. Riprova più tardi.</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  title: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  link: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted, textDecorationLine: "underline" },
}));
