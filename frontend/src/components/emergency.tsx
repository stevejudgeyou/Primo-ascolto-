// Schermata di emergenza a tutto schermo. Compare quando il controllo del pericolo trova parole di rischio.
// I numeri sono quelli decisi nel PRD; ogni riga si può toccare per chiamare.
// Orari controllati sul web il 22/12/2026: vanno confermati con le associazioni prima del lancio.
import Feather from "@react-native-vector-icons/feather";
import { useState } from "react";
import { Linking, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { PrimaryButton } from "@/src/components/ui";
import { StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export const EMERGENCY_NUMBERS = [
  { label: "Emergenza", detail: "Se sei in pericolo adesso", number: "112" },
  { label: "Telefono Amico", detail: "24 ore su 24. Dalle 18 alle 21 anche WhatsApp: 324\u00a0011\u00a07252", number: "02 2327 2327" },
  { label: "Samaritans", detail: "Se pensi al suicidio.\nTutti i giorni, 13-22", number: "06 7720 8977" },
  { label: "Antiviolenza e stalking", detail: "Gratuito, 24 ore su 24", number: "1522" },
] as const;

export function EmergencyScreen({
  visible,
  onContinue,
  onStop,
  continueLabel = "Continua il racconto",
  stopLabel = "Interrompi il racconto",
  note = "In questo momento nessuno sta leggendo quello che racconti. Lo psicologo che sceglierai può metterci fino a 48 ore a rispondere.",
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
            Da quello che racconti potresti essere in un momento molto difficile. Se ti senti in pericolo, chiama subito il 112 o
            uno di questi numeri.
          </Text>
          {/* Prima dei numeri: sui telefoni piccoli in fondo non si vedrebbe */}
          <Text style={styles.note}>{note}</Text>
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
        </ScrollView>
        <View style={styles.footer}>
          <PrimaryButton testID="emergency-continue-button" label={continueLabel} onPress={onContinue} />
          {onStop ? <PrimaryButton testID="emergency-stop-button" label={stopLabel} variant="ghost" onPress={onStop} /> : null}
        </View>
      </View>
    </Modal>
  );
}

/**
 * I numeri di emergenza quando il server dice che vanno ancora mostrati (story.emergency_due): pericolo nella
 * trascrizione, notato solo dall'IA, oppure app chiusa prima di vederli. Da mettere in ogni schermata dopo il racconto.
 */
export function SessionEmergency({ session, moment }: { session: StorySession | null; moment: "story" | "analysis" }) {
  const [closed, setClosed] = useState(false);
  function close() {
    setClosed(true);
    if (session)
      api(`/sessions/${session.id}/emergency`, {
        method: "POST",
        auth: true,
        body: { choice: "continue", at_s: moment === "story" ? (session.audio?.duration_s ?? 0) : 0, moment },
      }).catch(() => {}); // non salvato: la schermata tornerà alla prossima apertura
  }
  return <EmergencyScreen visible={!!session?.risk.emergency_due && !closed} onContinue={close} continueLabel="Ho capito, continua" />;
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, gap: spacing.md },
  icon: { width: 52, height: 52, borderRadius: radius.pill, backgroundColor: c.error, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 38, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.onSurface },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 64,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  rowLabel: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  rowDetail: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  number: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.error, fontVariant: ["tabular-nums"] },
  note: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface, lineHeight: 20, marginBottom: spacing.sm },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, gap: spacing.sm },
}));
