// Schermata di emergenza a tutto schermo. Compare quando il controllo del pericolo trova parole di rischio.
// I numeri sono quelli decisi nel PRD; ogni riga si può toccare per chiamare.
import Feather from "@react-native-vector-icons/feather";
import { Linking, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export const EMERGENCY_NUMBERS = [
  { label: "Emergenza", detail: "Se sei in pericolo adesso", number: "112" },
  { label: "Telefono Amico", detail: "Ascolto, anche su WhatsApp 324 011 7252", number: "02 2327 2327" },
  { label: "Samaritans", detail: "Se stai pensando al suicidio", number: "06 7720 8977" },
  { label: "Antiviolenza e stalking", detail: "Gratuito, 24 ore su 24", number: "1522" },
] as const;

export function EmergencyScreen({
  visible,
  onContinue,
  onStop,
  continueLabel = "Continua il racconto",
  stopLabel = "Interrompi il racconto",
  note = "Il tuo racconto verrà letto con priorità dallo psicologo.",
}: {
  visible: boolean;
  onContinue: () => void;
  onStop?: () => void;
  continueLabel?: string;
  stopLabel?: string;
  note?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onContinue}>
      <View style={[styles.root, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.lg }]} testID="emergency-screen">
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.icon}>
            <Feather name="heart" size={26} color={colors.onError} />
          </View>
          <Text style={styles.title}>Qualcuno può aiutarti, adesso.</Text>
          <Text style={styles.body}>
            Da quello che hai scritto potresti essere in un momento molto difficile. Se ti senti in pericolo, chiama subito il 112 o
            uno di questi numeri.
          </Text>
          {EMERGENCY_NUMBERS.map((n) => (
            <Pressable
              key={n.number}
              testID={`emergency-call-${n.number.replace(/\s/g, "")}`}
              accessibilityRole="button"
              accessibilityLabel={`Chiama ${n.label}, ${n.number}`}
              onPress={() => Linking.openURL(`tel:${n.number.replace(/\s/g, "")}`)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}
            >
              <Feather name="phone" size={20} color={colors.error} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>{n.label}</Text>
                <Text style={styles.rowDetail}>{n.detail}</Text>
              </View>
              <Text style={styles.number}>{n.number}</Text>
            </Pressable>
          ))}
          <Text style={styles.small}>{note}</Text>
        </ScrollView>
        <View style={styles.footer}>
          <PrimaryButton testID="emergency-continue-button" label={continueLabel} onPress={onContinue} />
          {onStop ? <PrimaryButton testID="emergency-stop-button" label={stopLabel} variant="ghost" onPress={onStop} /> : null}
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, gap: spacing.md },
  icon: { width: 52, height: 52, borderRadius: radius.pill, backgroundColor: c.error, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 38, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.onSurface, marginBottom: spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    minHeight: 64,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  rowLabel: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  rowDetail: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  number: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.error, fontVariant: ["tabular-nums"] },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.muted, lineHeight: 20, marginTop: spacing.sm },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, gap: spacing.sm },
}));
