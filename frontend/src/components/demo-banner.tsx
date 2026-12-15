// Versione di prova online (EXPO_PUBLIC_DEMO=true): una striscia sempre visibile in alto.
// Chi capita sul sito per sbaglio deve capire subito che non è un servizio attivo.
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fontSize, fonts, makeStyles, spacing } from "@/src/theme";

export const IS_DEMO = process.env.EXPO_PUBLIC_DEMO === "true";

export function DemoBanner() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  if (!IS_DEMO) return null;
  return (
    <View style={[styles.bar, { paddingTop: insets.top + spacing.xs }]} testID="demo-banner" accessibilityRole="alert">
      <Text style={styles.text}>
        Versione di prova: usa solo dati inventati. Non è un servizio attivo. In caso di emergenza chiama il 112.
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  bar: { backgroundColor: c.onSurface, paddingHorizontal: spacing.md, paddingBottom: spacing.xs },
  text: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 18, color: c.surface, textAlign: "center" },
}));
