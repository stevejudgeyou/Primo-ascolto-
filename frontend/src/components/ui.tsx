import Feather from "@react-native-vector-icons/feather";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { ReactNode } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fontSize, fonts, GROUND, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export function PrimaryButton({
  label,
  onPress,
  disabled,
  loading,
  testID,
  variant = "primary",
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  testID: string;
  /** `link`: solo testo, per le azioni meno importanti. */
  variant?: "primary" | "ghost" | "link";
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const isGhost = variant !== "primary";
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={() => {
        if (Platform.OS !== "web") Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        variant === "ghost" && styles.buttonGhost,
        variant === "link" && styles.buttonLink,
        (disabled || loading) && styles.buttonDisabled,
        pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isGhost ? colors.brandPrimary : colors.onBrandPrimary} />
      ) : (
        <Text style={[styles.buttonText, isGhost && styles.buttonTextGhost, variant === "link" && styles.buttonTextLink]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function TopBar({ step, total, testID }: { step?: number; total?: number; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]} testID={testID}>
      <Pressable testID={`${testID}-back`} hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={styles.backBtn} accessibilityLabel="Indietro">
        <Feather name="arrow-left" size={22} color={colors.onSurface} />
      </Pressable>
      {step && total ? <Text style={styles.stepText}>Passo {step} di {total}</Text> : null}
      <View style={styles.backBtn} />
    </View>
  );
}

/**
 * La barra ferma in fondo. `emergencyID`: nelle schermate della persona aggiunge sotto i bottoni la riga del 112,
 * sempre visibile. `ground`: continua il prato della testa (vedi HeadScene).
 */
export function Footer({ children, ground, emergencyID, fullNote }: { children?: ReactNode; ground?: boolean; emergencyID?: string; fullNote?: boolean }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.footer, ground && styles.footerGround, { paddingBottom: insets.bottom + (emergencyID ? spacing.sm : spacing.lg) }]}>
      {children}
      {emergencyID ? <EmergencyLine testID={emergencyID} full={fullNote} /> : null}
    </View>
  );
}

/** Il 112 in una riga da toccare per chiamare. `full`: ricorda anche che l'app non è un servizio di emergenza. */
export function EmergencyLine({ testID, full }: { testID: string; full?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={() => Linking.openURL("tel:112")}
      style={styles.line}
      accessibilityRole="button"
      accessibilityLabel={`${full ? "Non è un servizio di emergenza. " : ""}Se sei in pericolo chiama il 112`}
    >
      {full ? <Text style={styles.lineText}>Non è un servizio di emergenza.</Text> : null}
      <View style={styles.lineRow}>
        <Feather name="phone" size={16} color={colors.errorStrong} />
        <Text style={styles.lineText}>
          In pericolo? Chiama il <Text style={styles.lineStrong}>112</Text>
        </Text>
      </View>
    </Pressable>
  );
}

export function ErrorText({ message, testID }: { message: string; testID: string }) {
  const styles = useStyles();
  if (!message) return null;
  return (
    <Text testID={testID} style={styles.error}>
      {message}
    </Text>
  );
}

const useStyles = makeStyles((c) => ({
  button: {
    minHeight: 52,
    borderRadius: radius.pill,
    backgroundColor: c.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
  },
  buttonGhost: { backgroundColor: "transparent", borderWidth: 1, borderColor: c.borderStrong },
  buttonLink: { backgroundColor: "transparent", minHeight: 44 },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: c.onBrandPrimary, fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "600" },
  buttonTextGhost: { color: c.onSurface },
  buttonTextLink: { fontSize: fontSize.base },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    backgroundColor: c.surface,
  },
  backBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  stepText: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, letterSpacing: 0.5 },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: c.surface,
    borderTopWidth: 1,
    borderTopColor: c.divider,
    gap: spacing.sm,
  },
  footerGround: { backgroundColor: GROUND, borderTopWidth: 0 },
  line: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  lineRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lineText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  lineStrong: { color: c.errorStrong, fontWeight: "700" },
  error: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.error, lineHeight: 20 },
}));
