// Schermata di emergenza a tutto schermo. Compare quando il controllo del pericolo trova parole di rischio.
// I numeri sono quelli decisi nel PRD; ogni riga si può toccare per chiamare.
// Orari controllati sul web il 22/12/2026: vanno confermati con le associazioni prima del lancio.
import Feather from "@react-native-vector-icons/feather";
import { useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { call } from "@/src/call";
import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { Footer, PrimaryButton } from "@/src/components/ui";
import { StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export const EMERGENCY_NUMBERS = [
  { label: "Emergenza", detail: "Se sei in pericolo adesso", number: "112" },
  { label: "Telefono Amico", detail: "24 ore su 24. Dalle 18 alle 21 anche WhatsApp: 324\u00a0011\u00a07252", number: "02 2327 2327" },
  { label: "Samaritans", detail: "Se pensi al suicidio.\nTutti i giorni, 13-22", number: "06 7720 8977" },
  { label: "Antiviolenza e stalking", detail: "Gratuito, 24 ore su 24", number: "1522" },
] as const;

// La domanda per tutti dopo il racconto (parole approvate da Stefano, 23/12/2026).
export const SAFETY_QUESTION =
  "In questo periodo ti capita di pensare di farti del male o di non voler più vivere, oppure hai paura di qualcuno?";
export const SAFETY_ANSWERS = { no: "No", yes: "Sì", skip: "Preferisco non rispondere" } as const;

// Il nome della finestra per il lettore di schermo (solo nel browser)
const NUMBERS_NAME = "Numeri di aiuto";

type EmergencyProps = {
  onContinue: () => void;
  onStop?: () => void;
  continueLabel?: string;
  stopLabel?: string;
  intro?: string;
  note?: string;
};

export function EmergencyScreen({ visible, ...props }: EmergencyProps & { visible: boolean }) {
  return (
    <Modal visible={visible} animationType="fade" {...{ "aria-label": NUMBERS_NAME }} onRequestClose={props.onContinue}>
      <Numbers {...props} />
    </Modal>
  );
}

function Numbers({
  onContinue,
  onStop,
  continueLabel = "Continua il racconto",
  stopLabel = "Interrompi il racconto",
  intro = "Da quello che racconti potresti essere in un momento molto difficile.",
  note = "In questo momento nessuno sta leggendo quello che racconti. Lo psicologo che sceglierai può metterci fino a 48 ore a rispondere.",
}: EmergencyProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.lg }]} testID="emergency-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.icon}>
          <Feather name="heart" size={26} color={colors.onError} />
        </View>
        <Text {...h1} style={styles.title}>Qualcuno può aiutarti, adesso.</Text>
        <Text style={styles.body}>{intro} Se ti senti in pericolo, chiama subito il 112 o uno di questi numeri.</Text>
        {/* Prima dei numeri: sui telefoni piccoli in fondo non si vedrebbe */}
        <Text style={styles.note}>{note}</Text>
        {EMERGENCY_NUMBERS.map((n) => (
          <Pressable
            key={n.number}
            testID={`emergency-call-${n.number.replace(/\s/g, "")}`}
            accessibilityRole="button"
            accessibilityLabel={`Chiama ${n.label}, ${n.number}`}
            onPress={() => call(n.number)}
            style={({ pressed }) => [styles.row, n.number === "112" && styles.rowMain, pressed && { opacity: 0.8 }]}
          >
            <Feather name="phone" size={n.number === "112" ? 24 : 20} color={n.number === "112" ? colors.onError : colors.errorStrong} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, n.number === "112" && styles.onMain]}>{n.label}</Text>
              <Text style={[styles.rowDetail, n.number === "112" && styles.onMain]}>{n.detail}</Text>
            </View>
            <Text style={[styles.number, n.number === "112" && styles.numberMain]}>{n.number}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.footer}>
        {/* Solo il bordo: la cosa più evidente della pagina dev'essere il 112, non il bottone per andare avanti */}
        <PrimaryButton testID="emergency-continue-button" label={continueLabel} variant="ghost" onPress={onContinue} />
        {onStop ? <PrimaryButton testID="emergency-stop-button" label={stopLabel} variant="ghost" onPress={onStop} /> : null}
      </View>
    </View>
  );
}

type Answer = keyof typeof SAFETY_ANSWERS;

function Question({ onAnswer }: { onAnswer: (a: Answer) => void }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.xl }]} testID="safety-question">
      <ScrollView contentContainerStyle={[styles.content, styles.question]}>
        {/* Nel browser il primo elemento attivabile prende il fuoco: deve essere la domanda, non il bottone "No",
            che sembrerebbe già scelto e partirebbe premendo Invio */}
        <View tabIndex={-1} style={{ gap: spacing.md, outlineStyle: "solid", outlineWidth: 0 }} testID="safety-question-text">
          <Text style={styles.body}>È una domanda che facciamo a tutti.</Text>
          <Text {...h1} style={styles.title}>{SAFETY_QUESTION}</Text>
        </View>
        <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
          {(["no", "yes", "skip"] as const).map((a) => (
            <PrimaryButton key={a} testID={`safety-${a}-button`} label={SAFETY_ANSWERS[a]} variant="ghost" onPress={() => onAnswer(a)} />
          ))}
        </View>
        <Text style={[styles.rowDetail, { fontSize: fontSize.base }]}>La risposta la vedrà solo lo psicologo che sceglierai.</Text>
      </ScrollView>
      <Footer emergencyID="safety-emergency-112" />
    </View>
  );
}

/**
 * Da mettere in ogni schermata dopo il racconto. Mostra, una dopo l'altra:
 * - i numeri di emergenza quando il server dice che vanno ancora mostrati (story.emergency_due): pericolo nella
 *   trascrizione, notato solo dall'IA, oppure app chiusa prima di vederli;
 * - la domanda per tutti, se manca la risposta; con "Sì" o "Preferisco non rispondere" tornano i numeri.
 * Un solo Modal che cambia contenuto: su iPhone due Modal di seguito possono non aprirsi.
 */
export function SessionEmergency({ session, moment }: { session: StorySession | null; moment: "story" | "analysis" }) {
  const [closed, setClosed] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [answerSeen, setAnswerSeen] = useState(false);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const fromAnswer = answer !== null && answer !== "no" && !answerSeen;
  const numbers = fromAnswer || (!!session?.risk.emergency_due && !closed);
  const question = !numbers && !!session?.risk.question_due && !answer;

  function reply(a: Answer) {
    setAnswer(a);
    // non salvata (es. niente rete): i numeri si vedono lo stesso e la domanda tornerà alla prossima schermata
    if (session) saving.current = api(`/sessions/${session.id}/safety`, { method: "POST", auth: true, body: { answer: a } }).catch(() => {});
  }

  function close() {
    const at = fromAnswer ? "question" : moment;
    setClosed(true);
    if (fromAnswer) setAnswerSeen(true);
    if (session)
      // dopo la risposta, altrimenti il server crederebbe che i numeri vadano ancora mostrati
      saving.current.then(() =>
        api(`/sessions/${session.id}/emergency`, {
          method: "POST",
          auth: true,
          body: { choice: "continue", at_s: at === "story" ? (session.audio?.duration_s ?? 0) : 0, moment: at },
        }).catch(() => {}), // non salvato: la schermata tornerà alla prossima apertura
      );
  }

  return (
    <Modal visible={numbers || question} animationType="fade" {...{ "aria-label": numbers ? NUMBERS_NAME : "Una domanda per te" }} onRequestClose={numbers ? close : () => {}}>
      {numbers ? (
        <Numbers
          onContinue={close}
          continueLabel="Ho capito, continua"
          intro={fromAnswer ? "Grazie per averci risposto. Questi numeri sono qui per te, se ti servono." : undefined}
        />
      ) : question ? (
        <Question onAnswer={reply} />
      ) : null}
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  // la finestra copre tutto lo schermo: su computer il testo resta in una colonna
  content: { paddingHorizontal: spacing.xl, gap: spacing.md, width: "100%", maxWidth: 600, alignSelf: "center" },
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
  rowMain: { minHeight: 76, backgroundColor: c.errorStrong, borderColor: c.errorStrong },
  onMain: { color: c.onError },
  rowLabel: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  rowDetail: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 20, color: c.muted },
  number: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.errorStrong, fontVariant: ["tabular-nums"] },
  numberMain: { fontSize: 28, color: c.onError },
  note: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface, lineHeight: 20, marginBottom: spacing.sm },
  question: { flexGrow: 1, justifyContent: "center" },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, gap: spacing.sm, width: "100%", maxWidth: 600, alignSelf: "center" },
}));
