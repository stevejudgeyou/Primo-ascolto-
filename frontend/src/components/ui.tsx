import Feather from "@react-native-vector-icons/feather";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { ReactNode, useEffect } from "react";
import { AccessibilityInfo, ActivityIndicator, Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { call } from "@/src/call";
import { usePanelTree, useWide } from "@/src/components/desktop";
import { JOURNEY } from "@/src/components/tree";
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

/** Le 6 tappe del percorso della persona e, per ogni schermata, a che punto si è (1,5 = a metà della seconda). */
const STAGES = ["Per iniziare", "Il racconto", "La rilettura", "Le preferenze", "La scelta", "La risposta"];
export const PROGRESS = {
  age: 0.25,
  alias: 0.5,
  consent: 0.75,
  consentSigned: 1,
  storyMode: 1.25,
  story: 1.5,
  storySent: 2,
  review: 2.5,
  reviewConfirmed: 3,
  choices: 3.5,
  match: 4.5,
  waiting: 5.5,
  accepted: 6,
} as const;

/** Quanto è cresciuto l'albero a quel punto del percorso (su computer si vede sempre, nel riquadro a destra). */
function treeAt(progress: number) {
  if (progress < PROGRESS.consentSigned) return JOURNEY.onboarding;
  if (progress < PROGRESS.storySent) return JOURNEY.storyStart;
  if (progress < PROGRESS.review) return JOURNEY.storyEnd;
  if (progress < PROGRESS.choices) return JOURNEY.review;
  if (progress < PROGRESS.match) return JOURNEY.choices;
  return progress < PROGRESS.accepted ? JOURNEY.proposal : JOURNEY.accepted;
}

function Progress({ value }: { value: number }) {
  const styles = useStyles();
  const stage = Math.min(STAGES.length, Math.ceil(value));
  return (
    <View
      style={styles.progress}
      testID="progress"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Tappa ${stage} di ${STAGES.length}: ${STAGES[stage - 1]}`}
    >
      {STAGES.map((name, i) => (
        <View key={name} style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.max(0, Math.min(1, value - i)) * 100}%` }]} />
        </View>
      ))}
    </View>
  );
}

/** `progress`: la barra del percorso (vedi PROGRESS). `back={false}`: schermate da cui non si torna indietro. */
export function TopBar({ progress, back = true, testID }: { progress?: number; back?: boolean; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  usePanelTree(progress === undefined ? undefined : treeAt(progress), progress === PROGRESS.accepted);
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]} testID={testID}>
      {back ? (
        <Pressable testID={`${testID}-back`} hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Indietro">
          <Feather name="arrow-left" size={22} color={colors.onSurface} />
        </Pressable>
      ) : null}
      {progress === undefined ? null : <Progress value={progress} />}
    </View>
  );
}

/**
 * La barra ferma in fondo. `emergencyID`: nelle schermate della persona aggiunge sotto i bottoni la riga del 112,
 * sempre visibile. `ground`: continua il prato della testa (vedi HeadScene).
 */
export function Footer({ children, ground, plain, emergencyID, fullNote }: { children?: ReactNode; ground?: boolean; plain?: boolean; emergencyID?: string; fullNote?: boolean }) {
  const styles = useStyles();
  const wide = useWide(); // su computer la testa è nel riquadro a destra: niente prato qui; `plain`: pagina corta, niente riga
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.footer, ground && !wide && styles.footerGround, wide && (ground || plain) && styles.footerPlain, { paddingBottom: insets.bottom + (emergencyID ? spacing.sm : spacing.lg) }]}>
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
      onPress={() => call("112")}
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

/** Un errore: il lettore di schermo lo legge appena compare. */
export function ErrorText({ message, center, testID }: { message: string; center?: boolean; testID: string }) {
  const styles = useStyles();
  useEffect(() => {
    // Su iPhone non esiste un modo per dichiararlo: va annunciato a mano
    if (message && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  if (!message) return null;
  return (
    <Text testID={testID} style={[styles.error, center && { textAlign: "center" }]} role="alert" accessibilityLiveRegion="assertive">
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
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    backgroundColor: c.surface,
  },
  backBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  progress: { flex: 1, maxWidth: 420, flexDirection: "row", gap: 6, paddingHorizontal: spacing.sm },
  progressTrack: { flex: 1, height: 5, borderRadius: radius.pill, backgroundColor: c.borderStrong, overflow: "hidden" },
  progressFill: { height: 5, borderRadius: radius.pill, backgroundColor: c.brandSecondary },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: c.surface,
    borderTopWidth: 1,
    borderTopColor: c.divider,
    gap: spacing.sm,
  },
  footerPlain: { borderTopWidth: 0, paddingTop: spacing.lg },
  footerGround: { backgroundColor: GROUND, borderTopWidth: 0 },
  line: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  lineRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lineText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  lineStrong: { color: c.errorStrong, fontWeight: "700" },
  error: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.errorStrong, lineHeight: 20 },
}));
