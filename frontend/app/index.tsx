import Feather from "@react-native-vector-icons/feather";
import { Href, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { h1, h2 } from "@/src/a11y";
import { api, ApiError, getPersonToken, setPersonToken } from "@/src/api";
import { SoonCard } from "@/src/components/booking";
import { IS_DEMO } from "@/src/components/demo-banner";
import { usePanelTree, useWide } from "@/src/components/desktop";
import { HeadScene } from "@/src/components/head-scene";
import { LogoMark } from "@/src/components/logo";
import { AccountLink } from "@/src/components/retention";
import { JOURNEY } from "@/src/components/tree";
import { EmergencyLine, ErrorText, Footer, PrimaryButton } from "@/src/components/ui";
import { fmtDay } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const POINTS = [
  { icon: "mic", text: "Racconti a voce o per iscritto" },
  { icon: "edit-2", text: "Rileggi e togli quello che vuoi" },
  { icon: "user-check", text: "Scegli tra psicologi verificati" },
] as const;

export default function Welcome() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  usePanelTree(JOURNEY.welcome);
  // Telefono: testo in alto e la testa in fondo, sopra i bottoni.
  // Computer: la testa è nel riquadro verde a destra (vedi desktop.tsx).
  const wide = useWide();
  const compact = !wide && height < 720; // telefoni piccoli: testo più raccolto, così la testa ci sta intera
  const [checking, setChecking] = useState(true);
  // La home si apre sempre (anche con la freccia indietro o scrivendo l'indirizzo):
  // chi ha già iniziato trova "Riprendi da dove eri" invece di "Inizia".
  const [resume, setResume] = useState<Href | null>(null);
  // Lo psicologo non risponde o non è disponibile: si può scegliere un altro
  const [update, setUpdate] = useState(false);
  const [sent, setSent] = useState(false);
  const [soon, setSoon] = useState<string | null>(null); // l'incontro di oggi o di domani
  const [deletedAt, setDeletedAt] = useState<string | null>(null); // racconto cancellato dopo 30 giorni, account rimasto
  // Il server non risponde: l'accesso resta sul telefono, si può riprovare
  const [offline, setOffline] = useState(false);
  const [restarting, setRestarting] = useState(false);

  const load = useCallback(async () => {
    const token = await getPersonToken();
    if (!token) {
      setResume(null);
      setUpdate(false);
      setOffline(false);
    } else {
      try {
        const me = await api("/persons/me", { auth: true });
        if (me.token) await setPersonToken(me.token); // resta collegato finché usa l'app
        const next: Href =
          !me.consent
            ? "/onboarding/consent"
            : me.step
              ? `/story/${me.step as "record" | "write" | "sent" | "review" | "choices" | "match"}`
              : me.story_deleted_at
                ? "/story"
                : "/onboarding/done";
        setResume(next);
        const meeting = me.request?.booking;
        // Anche quando tocca alla persona scegliere un orario, o lo psicologo ha disdetto: qui senza dire di che si tratta
        setUpdate(!!me.request?.can_change || meeting?.status === "proposed" || (meeting?.status === "cancelled" && meeting.by === "psy"));
        setSent(!!me.request);
        setSoon(meeting?.soon ?? null);
        setDeletedAt(me.story_deleted_at);
        setOffline(false);
      } catch (e) {
        // Solo se l'accesso non vale più si dimentica: con la rete assente la persona perderebbe il racconto
        if (e instanceof ApiError && e.status === 401) {
          await setPersonToken(null);
          setResume(null);
          setUpdate(false);
          setOffline(false);
        } else setOffline(true);
      }
    }
    setChecking(false);
  }, []);

  // Ogni volta che si torna qui: il punto a cui riprendere può essere cambiato
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Solo nella versione di prova: questo dispositivo dimentica la prova e si riparte da "Inizia"
  async function restart() {
    await setPersonToken(null);
    setRestarting(false);
    await load();
  }

  if (checking) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={colors.brandPrimary} />
      </View>
    );
  }

  const intro = (
    <>
      <View style={styles.brand} testID="welcome-brand">
        <LogoMark size={28} />
        <Text style={styles.kicker}>AscoltaMente · il primo ascolto</Text>
      </View>
      <Text {...h1} style={[styles.title, wide && styles.titleWide]}>
        {"Un primo passo,\nal tuo ritmo."}
      </Text>
      <Text style={styles.lead}>
        Racconta cosa stai vivendo. Ti aiutiamo a trovare lo psicologo più adatto a te.
      </Text>
      {POINTS.map((p, i) => (
        <Animated.View key={p.icon} entering={FadeInDown.delay(120 * i).duration(400)} style={styles.point}>
          <View style={[styles.pointIcon, compact && styles.pointIconSmall]}>
            <Feather name={p.icon} size={compact ? 15 : 18} color={colors.onWarm} />
          </View>
          <Text style={styles.pointText}>{p.text}</Text>
        </Animated.View>
      ))}
    </>
  );
  const buttons = (
    <>
      {soon && resume && !offline && !restarting ? (
        <SoonCard testID="welcome-soon" text={`Hai un appuntamento ${soon}`} onPress={() => router.push("/story/booking")} />
      ) : null}
      {update ? (
        <View style={styles.update} testID="welcome-update">
          <Feather name="info" size={20} color={colors.onWarm} />
          <Text style={styles.updateText}>C&apos;è un aggiornamento sulla tua richiesta.</Text>
        </View>
      ) : null}
      {resume && deletedAt && !offline && !restarting ? (
        <View style={styles.update} testID="welcome-story-deleted">
          <Feather name="info" size={20} color={colors.onWarm} />
          <Text style={styles.updateText}>
            Il {fmtDay(deletedAt)} abbiamo cancellato il tuo racconto, per proteggere i tuoi dati. Il tuo account c&apos;è ancora: quando vuoi
            puoi raccontare di nuovo. Se non apri l&apos;app per 12 mesi, cancelliamo anche quello.
          </Text>
        </View>
      ) : null}
      {offline ? (
        <>
          <ErrorText testID="welcome-offline" message="Non riusciamo a collegarci. Quello che hai già salvato resta: riprova tra poco." />
          <PrimaryButton
            testID="welcome-retry-button"
            label="Riprova"
            onPress={() => {
              setChecking(true);
              load();
            }}
          />
        </>
      ) : restarting ? (
        <>
          <Text {...h2} style={styles.ask}>Questa prova non si potrà più riaprire da qui. Vuoi ricominciare da capo?</Text>
          <PrimaryButton testID="welcome-restart-confirm-button" label="Sì, ricomincia" onPress={restart} />
          <PrimaryButton testID="welcome-restart-cancel-button" label="No, torna indietro" variant="ghost" onPress={() => setRestarting(false)} />
        </>
      ) : resume ? (
        <>
          <PrimaryButton testID="welcome-resume-button" label={deletedAt ? "Inizia un nuovo racconto" : sent ? "Vai alla tua richiesta" : "Riprendi da dove eri"} onPress={() => router.push(resume)} />
          {deletedAt ? <AccountLink testID="welcome-account-link" /> : null}
          {IS_DEMO ? (
            <PrimaryButton testID="welcome-restart-button" label="Ricomincia da capo (solo in prova)" variant="link" onPress={() => setRestarting(true)} />
          ) : null}
        </>
      ) : (
        <>
          <PrimaryButton testID="welcome-start-button" label="Inizia" onPress={() => router.push("/onboarding/age")} />
          <PrimaryButton testID="welcome-recover-button" label="Hai già un codice? Entra qui" variant="link" onPress={() => router.push("/recovery/enter")} />
        </>
      )}
      <PrimaryButton testID="welcome-psy-button" label="Sei psicologa o psicologo? Entra qui" variant="link" onPress={() => router.push("/psy/login")} />
    </>
  );

  if (wide) {
    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.wideContent} testID="welcome-screen">
        <View style={styles.wideInner}>
          {intro}
          <View style={styles.wideButtons}>
            {buttons}
            <EmergencyLine testID="welcome-emergency-112" full />
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={styles.root} testID="welcome-screen">
      <ScrollView contentContainerStyle={[styles.body, compact && { gap: spacing.sm }, { paddingTop: insets.top + (compact ? spacing.md : spacing.xl) }]}>
        {intro}
        <HeadScene growth={JOURNEY.welcome} testID="welcome-tree" />
      </ScrollView>
      <Footer ground emergencyID="welcome-emergency-112" fullNote>
        {buttons}
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center" },
  wideContent: { flexGrow: 1, justifyContent: "center", paddingLeft: "14%", paddingRight: 40, paddingVertical: spacing["3xl"] },
  wideInner: { maxWidth: 460, gap: spacing.lg },
  wideButtons: { marginTop: spacing.md, gap: spacing.sm },
  brand: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  kicker: { fontFamily: fonts.text, fontSize: fontSize.sm, letterSpacing: 2, color: c.onBrandTertiary },
  title: { fontFamily: fonts.display, fontSize: 34, lineHeight: 42, color: c.onSurface, fontWeight: "500" },
  titleWide: { fontSize: 48, lineHeight: 53 },
  body: { flexGrow: 1, paddingHorizontal: spacing.xl, gap: spacing.lg },
  lead: { fontFamily: fonts.display, fontSize: fontSize.xl, lineHeight: 30, color: c.onSurface },
  point: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  pointIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: c.warmStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  update: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.warm },
  updateText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  ask: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  pointIconSmall: { width: 28, height: 28 },
  pointText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 22, color: c.onSurface },
}));
