// Invito a creare il codice per cambiare telefono. Compare quando c'è una richiesta aperta:
// è lì che perdere il telefono vorrebbe dire perdere il contatto con lo psicologo.
import Feather from "@react-native-vector-icons/feather";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";

import { h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { PrimaryButton } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export function RecoveryCard({ testID }: { testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [missing, setMissing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      api<{ recovery_code_at: string | null }>("/persons/me", { auth: true })
        .then((me) => setMissing(!me.recovery_code_at))
        .catch(() => {});
    }, []),
  );

  if (!missing) return null;
  return (
    <View style={styles.box} testID={testID}>
      <View style={styles.row}>
        <Feather name="key" size={18} color={colors.brandPrimary} />
        <Text {...h2} style={styles.title}>E se cambi telefono?</Text>
      </View>
      <Text style={styles.body}>Puoi entrare solo da questo dispositivo. Con un codice ritrovi racconto e chat anche da un altro.</Text>
      <PrimaryButton testID={`${testID}-button`} label="Crea il codice" variant="ghost" onPress={() => router.push("/recovery")} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  title: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
}));
