// Step 6: la persona conferma i temi proposti dall'IA e indica le sue preferenze.
// Le sue scelte valgono più di quelle dell'IA e servono allo Step 7 (match.tsx) per scegliere lo psicologo.
import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1, h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { SessionEmergency } from "@/src/components/emergency";
import { Band, HoursPicker, PENDING_MESSAGE } from "@/src/components/hours";
import { Problems, Spot, useMissing } from "@/src/components/missing";
import { ErrorText, Footer, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { Choices, Gender, Mode, StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type ThemeGroup = { title: string; themes: string[] };
const MAX_THEMES = 5;
const MODE_LABELS: { value: Mode; label: string }[] = [
  { value: "online", label: "Online" },
  { value: "di persona", label: "Di persona" },
  { value: "indifferente", label: "Indifferente" },
];
const GENDER_LABELS: { value: Gender; label: string }[] = [
  { value: "donna", label: "Una psicologa" },
  { value: "uomo", label: "Uno psicologo" },
  { value: "indifferente", label: "Indifferente" },
];

export default function ChoicesScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [session, setSession] = useState<StorySession | null>(null);
  const sessionId = session?.id;
  const [groups, setGroups] = useState<ThemeGroup[] | null>(null);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [themes, setThemes] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode | null>(null);
  const [city, setCity] = useState("");
  const [budget, setBudget] = useState("");
  const [gender, setGender] = useState<Gender>("indifferente");
  const [hours, setHours] = useState<Band[]>([]);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [hoursPending, setHoursPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const [{ groups: list }, s] = await Promise.all([
          api<{ groups: ThemeGroup[] }>("/themes"),
          api<StorySession | null>("/sessions/current", { auth: true }),
        ]);
        if (!s?.review?.confirmed_at) return router.replace("/story/review");
        if (s.match?.status === "pending" || s.match?.status === "accepted") return router.replace("/story/match");
        setSession(s);
        setGroups(list);
        const ai = s.analysis?.themes ?? [];
        setSuggested(ai);
        // Se ha già confermato, riparte dalle sue scelte; altrimenti dalle proposte dell'IA
        const c: Partial<Choices> = s.choices ?? {
          themes: ai.slice(0, MAX_THEMES),
          mode: (s.analysis?.preferences?.mode as Mode) ?? undefined,
          city: s.analysis?.preferences?.city ?? null,
          max_budget_eur: s.analysis?.preferences?.max_budget_eur ?? null,
        };
        setThemes(c.themes ?? []);
        setMode(c.mode ?? null);
        setCity(c.city ?? "");
        setBudget(c.max_budget_eur != null ? String(Math.round(c.max_budget_eur)) : "");
        setGender(c.gender ?? "indifferente");
        setHours(c.hours ?? []);
        setHoursOpen(!!c.hours?.length);
      } catch (e: any) {
        setError(e.message);
      }
    })();
  }, []);

  function toggleTheme(t: string) {
    setSaved(false);
    setThemes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length < MAX_THEMES ? [...cur, t] : cur));
  }

  const needsCity = mode === "di persona";
  const budgetNum = budget.trim() ? Number(budget) : null;
  const budgetOk = budgetNum === null || (Number.isInteger(budgetNum) && budgetNum >= 0 && budgetNum <= 1000);
  const problems: Problems = [];
  if (!themes.length) problems.push(["themes", "Scegli almeno un tema."]);
  if (!mode) problems.push(["mode", "Scegli come preferisci fare gli incontri. Se per te è uguale, tocca \"Indifferente\"."]);
  if (needsCity && !city.trim()) problems.push(["city", "Scrivi la città per gli incontri di persona."]);
  if (hoursPending) problems.push(["hours", PENDING_MESSAGE]);
  if (!budgetOk) problems.push(["budget", "Scrivi una cifra fino a 1000 euro, oppure lascia vuoto."]);
  const missing = useMissing(problems);

  async function save() {
    if (!sessionId || !missing.check()) return;
    setSaving(true);
    setError("");
    try {
      await api(`/sessions/${sessionId}/choices`, {
        method: "PUT",
        auth: true,
        body: { themes, mode, city: needsCity ? city.trim() : null, max_budget_eur: budgetNum, gender, hours },
      });
      setSaved(true);
      router.push("/story/match");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (!groups) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="choices-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  const left = MAX_THEMES - themes.length;
  const chip = (t: string) => {
    const on = themes.includes(t);
    return (
      <Pressable
        key={t}
        testID={`choices-theme-${t.replace(/\s+/g, "-")}`}
        accessibilityRole="checkbox"
        aria-checked={on}
        onPress={() => toggleTheme(t)}
        style={[styles.chip, on && styles.chipOn, !on && left === 0 && { opacity: 0.4 }]}
      >
        {on ? <Feather name="check" size={14} color={colors.onBrandPrimary} /> : null}
        <Text style={[styles.chipText, on && styles.chipTextOn]}>{t}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.root} testID="choices-screen">
      <SessionEmergency session={session} moment="analysis" />
      <TopBar progress={PROGRESS.choices} testID="choices-topbar" />
      <KeyboardAwareScrollView {...missing.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text {...h1} style={styles.title}>Di cosa vuoi parlare?</Text>
        {suggested.length ? (
          <View style={styles.fromStory} testID="choices-suggested">
            <Text style={styles.fromStoryText}>Dal tuo racconto. Tocca per togliere o rimettere.</Text>
            <View style={styles.chips}>{suggested.map(chip)}</View>
          </View>
        ) : null}
        <Text style={styles.body} testID="choices-left">
          {left === 0
            ? `Hai scelto ${MAX_THEMES} temi, il massimo. Per cambiarne uno, prima toglilo.`
            : themes.length === 0
              ? `Scegli i temi di cui vorresti parlare con lo psicologo, al massimo ${MAX_THEMES}.`
              : `Puoi aggiungerne ${left === 1 ? "ancora uno" : `altri ${left}`}.`}
        </Text>
        <Spot missing={missing} id="themes" above>
          <View style={{ gap: spacing.lg }} testID="choices-themes">
            {groups.map((g) => {
              const rest = g.themes.filter((t) => !suggested.includes(t));
              return rest.length ? (
                <View key={g.title} style={{ gap: spacing.sm }}>
                  <Text {...h2} style={styles.group}>{g.title}</Text>
                  <View style={styles.chips}>{rest.map(chip)}</View>
                </View>
              ) : null;
            })}
          </View>
        </Spot>

        <Text {...h2} style={styles.section}>Come preferisci fare gli incontri?</Text>
        <Spot missing={missing} id="mode">
          <Segmented testID="choices-mode" label="Come preferisci fare gli incontri?" options={MODE_LABELS} value={mode} onChange={(v) => { setMode(v); setSaved(false); }} />
        </Spot>
        {needsCity ? (
          <Spot missing={missing} id="city">
            <TextInput
              testID="choices-city-input"
              aria-label="In che città?"
              value={city}
              onChangeText={(v) => { setCity(v); setSaved(false); }}
              placeholder="In che città?"
              placeholderTextColor={colors.muted}
              maxLength={60}
              autoCapitalize="words"
              style={styles.input}
            />
          </Spot>
        ) : null}

        <Text {...h2} style={styles.section}>Quando potresti fare gli incontri?</Text>
        <Text style={styles.small}>
          Facoltativo. Se lo indichi, ti proponiamo prima chi ha posto in quei momenti. Questi orari li vedrà anche lo psicologo che scegli.
        </Text>
        {hoursOpen ? (
          <Spot missing={missing} id="hours">
            <HoursPicker testID="choices-hours" value={hours} onChange={(v, pending) => { setHours(v); setHoursPending(pending); setSaved(false); }} />
          </Spot>
        ) : (
          <PrimaryButton testID="choices-hours-open" label="Indica giorni e orari" variant="ghost" onPress={() => setHoursOpen(true)} />
        )}

        <Text {...h2} style={styles.section}>Quanto puoi spendere al massimo a seduta?</Text>
        <Spot missing={missing} id="budget">
          <View style={styles.budgetRow}>
            <TextInput
              testID="choices-budget-input"
              aria-label="Quanto puoi spendere al massimo a seduta, in euro. Lascia vuoto se non lo sai"
              value={budget}
              onChangeText={(v) => { setBudget(v.replace(/[^0-9]/g, "")); setSaved(false); }}
              placeholder="Non so"
              placeholderTextColor={colors.muted}
              keyboardType="number-pad"
              maxLength={4}
              style={[styles.input, { flex: 1 }]}
            />
            <Text style={styles.euro}>€</Text>
          </View>
        </Spot>
        <Text style={styles.small}>Lascia vuoto se non lo sai.</Text>

        <Text {...h2} style={styles.section}>Preferisci una psicologa o uno psicologo?</Text>
        <Text style={styles.small}>Facoltativo. Se scegli, ti proponiamo prima chi corrisponde alla tua preferenza.</Text>
        <Segmented testID="choices-gender" label="Preferisci una psicologa o uno psicologo?" options={GENDER_LABELS} value={gender} onChange={(v) => { setGender(v); setSaved(false); }} />

        <ErrorText testID="choices-error" message={error} />
        {saved ? (
          <View style={styles.done} testID="choices-saved">
            <Text style={styles.doneTitle}>Fatto, grazie.</Text>
            <Text style={styles.small}>Ora ti mostriamo lo psicologo più adatto a te.</Text>
          </View>
        ) : null}
      </KeyboardAwareScrollView>
      <Footer emergencyID="choices-emergency-112">
        <PrimaryButton testID="choices-save-button" label="Conferma le mie scelte" loading={saving} onPress={save} />
      </Footer>
    </View>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  testID,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.segmented} testID={testID} role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={`${testID}-${o.value.replace(/\s+/g, "-")}`}
            accessibilityRole="radio"
            aria-checked={on}
            onPress={() => onChange(o.value)}
            style={[styles.segment, on && styles.segmentOn]}
          >
            <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  section: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface, marginTop: spacing.lg },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  fromStory: { backgroundColor: c.warm, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  fromStoryText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  group: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onWarm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  chipOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.onSurface },
  chipTextOn: { color: c.onBrandPrimary, fontWeight: "600" },
  segmented: { flexDirection: "row", gap: spacing.sm },
  segment: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  segmentOn: { backgroundColor: c.brandTertiary, borderColor: c.brandPrimary },
  segmentText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.onSurface, textAlign: "center" },
  segmentTextOn: { color: c.onBrandTertiary, fontWeight: "700" },
  input: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: spacing.lg,
    fontFamily: fonts.text,
    fontSize: fontSize.lg,
    color: c.onSurface,
  },
  budgetRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  euro: { fontFamily: fonts.text, fontSize: fontSize.xl, color: c.muted },
  done: { padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.brandTertiary, gap: spacing.xs },
  doneTitle: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onBrandTertiary },
}));
