// Step 12: avviso della data di cancellazione e collegamento a "Il mio account".
import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { fmtDay } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const SOON_MS = 7 * 24 * 3600 * 1000;

export function DeleteNotice({ deleteAt, testID }: { deleteAt: string | null; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (!deleteAt) return null;
  // eslint-disable-next-line react-hooks/purity -- basta l'ora del momento in cui si apre la schermata
  const soon = new Date(deleteAt).getTime() - Date.now() < SOON_MS;
  return (
    <View style={[styles.box, soon && styles.boxSoon]} testID={testID}>
      <Feather name="clock" size={18} color={soon ? colors.error : colors.muted} />
      <Text style={styles.text}>
        {soon ? <Text style={styles.strong}>Attenzione: </Text> : null}
        Per proteggere i tuoi dati, se nessuno psicologo accetta la tua richiesta entro il{" "}
        <Text style={styles.strong}>{fmtDay(deleteAt)}</Text> cancelleremo il racconto. Il tuo account resta.
      </Text>
    </View>
  );
}

export function AccountLink({ testID }: { testID: string }) {
  const styles = useStyles();
  return (
    <Pressable testID={testID} onPress={() => router.push("/account")} style={styles.link} accessibilityRole="link">
      <Text style={styles.linkText}>Il mio account e i miei dati</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  box: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceSecondary },
  boxSoon: { borderWidth: 1, borderColor: c.error },
  text: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  strong: { fontWeight: "700", color: c.onSurface },
  link: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  linkText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.muted, textDecorationLine: "underline" },
}));
