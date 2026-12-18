import Feather from "@react-native-vector-icons/feather";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { ReactNode } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Tree } from "@/src/components/tree";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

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
  variant?: "primary" | "ghost";
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const isGhost = variant === "ghost";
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
        isGhost && styles.buttonGhost,
        (disabled || loading) && styles.buttonDisabled,
        pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isGhost ? colors.brandPrimary : colors.onBrandPrimary} />
      ) : (
        <Text style={[styles.buttonText, isGhost && styles.buttonTextGhost]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function TopBar({
  step,
  total,
  bloom,
  growth = 1,
  hideTree,
  testID,
}: {
  step?: number;
  total?: number;
  /** L'albero fiorito: lo psicologo ha accettato la richiesta. */
  bloom?: boolean;
  /** Quanto è cresciuto l'albero in questa tappa del percorso (vedi JOURNEY). */
  growth?: number;
  /** Niente albero in alto: la schermata ne ha già uno grande. */
  hideTree?: boolean;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]} testID={testID}>
      <Pressable testID={`${testID}-back`} hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={styles.backBtn} accessibilityLabel="Indietro">
        <Feather name="arrow-left" size={22} color={colors.onSurface} />
      </Pressable>
      {step && total ? <Text style={styles.stepText}>Passo {step} di {total}</Text> : null}
      {hideTree ? null : (
        <View style={styles.treeMark}>
          <Tree width={84} lights={false} bloom={bloom} growth={growth} memory="bar" testID={`${testID}-tree${bloom ? "-bloom" : ""}`} />
        </View>
      )}
    </View>
  );
}

/** `flat`: senza la riga sopra (al benvenuto la testa ci poggia come su un prato). */
export function Footer({ children, flat }: { children: ReactNode; flat?: boolean }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.footer, flat && { borderTopWidth: 0 }, { paddingBottom: insets.bottom + spacing.lg }]}>
      {children}
    </View>
  );
}

export function EmergencyNote({ testID }: { testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={() => Linking.openURL("tel:112")} style={styles.note} accessibilityRole="button">
      <Feather name="phone" size={18} color={colors.error} />
      <Text style={styles.noteText}>
        Non è un servizio di emergenza: se sei in pericolo chiama il <Text style={styles.noteStrong}>112</Text>
      </Text>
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
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: c.onBrandPrimary, fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "600" },
  buttonTextGhost: { color: c.onSurface },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    backgroundColor: c.surface,
  },
  backBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  treeMark: { width: 64, height: 44, alignItems: "flex-end", justifyContent: "center" },
  stepText: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, letterSpacing: 0.5 },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: c.surface,
    borderTopWidth: 1,
    borderTopColor: c.divider,
    gap: spacing.sm,
  },
  note: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
    minHeight: 44,
  },
  noteText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, color: c.onSurface, lineHeight: 20 },
  noteStrong: { color: c.error, fontWeight: "700" },
  error: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.error, lineHeight: 20 },
}));
