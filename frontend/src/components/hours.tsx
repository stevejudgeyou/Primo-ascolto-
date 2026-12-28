// Gli orari della settimana, per la persona (quando può) e per lo psicologo (quando ha posto).
// Si scelgono uno o più giorni e una fascia, poi si aggiunge. Il confronto lo fa il server (backend/hours.py).
import Feather from "@react-native-vector-icons/feather";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Chips } from "@/src/components/chips";
import { PrimaryButton } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export type Band = { day: number; start: string; end: string }; // 0 = lunedì; "12:00"

const DAYS = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
const PRESETS = [
  { label: "Mattina", from: 9 * 60, to: 13 * 60 },
  { label: "Pausa pranzo", from: 12 * 60, to: 14 * 60 },
  { label: "Pomeriggio", from: 14 * 60, to: 18 * 60 },
  { label: "Sera", from: 18 * 60, to: 21 * 60 },
];
const STEP = 30;
const MIN = 60; // almeno un'ora, come sul server
const FIRST = 6 * 60;
const LAST = 23 * 60;
const MAX_BANDS = 21;

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "09:00" -> "9", "12:30" -> "12:30" */
const short = (t: string) => t.replace(/^0/, "").replace(/:00$/, "");
const bandText = (b: Band) => `dalle ${short(b.start)} alle ${short(b.end)}`;

/** In ordine, con le fasce che si toccano unite (come fa il server). */
function merge(bands: Band[]): Band[] {
  const out: Band[] = [];
  for (const b of [...bands].sort((x, y) => x.day - y.day || x.start.localeCompare(y.start))) {
    const last = out[out.length - 1];
    if (last && last.day === b.day && b.start <= last.end) out[out.length - 1] = { ...last, end: b.end > last.end ? b.end : last.end };
    else out.push(b);
  }
  return out;
}

/** Da mostrare se la persona conferma con dei giorni scelti ma non ancora aggiunti. */
export const PENDING_MESSAGE = "Hai scelto dei giorni ma non li hai aggiunti: tocca \"Aggiungi questi orari\", oppure togli i giorni.";

export function HoursPicker({
  value,
  onChange,
  testID,
}: {
  value: Band[];
  onChange: (b: Band[], pending: boolean) => void; // pending: giorni scelti ma non ancora aggiunti
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [days, setDays] = useState<number[]>([]);
  const [from, setFrom] = useState(9 * 60);
  const [to, setTo] = useState(13 * 60);

  function pickDays(next: number[]) {
    setDays(next);
    onChange(value, next.length > 0);
  }
  function moveFrom(by: number) {
    const v = Math.min(Math.max(from + by, FIRST), LAST - MIN);
    setFrom(v);
    setTo(Math.max(to, v + MIN));
  }
  function moveTo(by: number) {
    const v = Math.min(Math.max(to + by, FIRST + MIN), LAST);
    setTo(v);
    setFrom(Math.min(from, v - MIN));
  }
  function add() {
    onChange(merge([...value, ...days.map((day) => ({ day, start: clock(from), end: clock(to) }))]), false);
    setDays([]);
  }

  return (
    <View style={{ gap: spacing.md }} testID={testID}>
      {value.map((b, i) => (
        <View key={b.day + b.start} style={styles.band} testID={`${testID}-band-${i}`}>
          <Text style={styles.bandText}>
            {DAYS[b.day]} {bandText(b)}
          </Text>
          <Pressable
            testID={`${testID}-remove-${i}`}
            accessibilityRole="button"
            accessibilityLabel={`Togli ${DAYS[b.day]} ${bandText(b)}`}
            onPress={() => onChange(value.filter((x) => x !== b), days.length > 0)}
            style={styles.remove}
          >
            <Feather name="x" size={20} color={colors.muted} />
          </Pressable>
        </View>
      ))}
      {value.length + 7 > MAX_BANDS ? (
        <Text style={styles.small}>Hai indicato molti orari: per aggiungerne altri, prima togline qualcuno.</Text>
      ) : (
        <View style={styles.box}>
          <Text style={styles.label}>In quali giorni?</Text>
          <Chips
            testID={`${testID}-day`}
            label="In quali giorni?"
            items={DAYS.map((d, i) => ({ value: String(i), label: d }))}
            isOn={(v) => days.includes(Number(v))}
            onPress={(v) => pickDays(days.includes(Number(v)) ? days.filter((d) => d !== Number(v)) : [...days, Number(v)])}
          />
          <Text style={styles.label}>A che ora?</Text>
          <Chips
            testID={`${testID}-preset`}
            label="A che ora?"
            items={PRESETS.map((p) => ({ value: p.label, label: p.label }))}
            isOn={(v) => PRESETS.some((p) => p.label === v && p.from === from && p.to === to)}
            onPress={(v) => {
              const p = PRESETS.find((x) => x.label === v)!;
              setFrom(p.from);
              setTo(p.to);
            }}
          />
          <View style={styles.times}>
            <Stepper testID={`${testID}-from`} label="Dalle" value={clock(from)} onMove={moveFrom} />
            <Stepper testID={`${testID}-to`} label="Alle" value={clock(to)} onMove={moveTo} />
          </View>
          {days.length ? <PrimaryButton testID={`${testID}-add`} label="Aggiungi questi orari" variant="ghost" onPress={add} /> : null}
        </View>
      )}
    </View>
  );
}

function Stepper({ label, value, onMove, testID }: { label: string; value: string; onMove: (by: number) => void; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const button = (by: number, icon: "minus" | "plus") => (
    <Pressable
      testID={`${testID}-${icon}`}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}: mezz'ora ${by < 0 ? "prima" : "dopo"}`}
      onPress={() => onMove(by)}
      style={styles.step}
    >
      <Feather name={icon} size={18} color={colors.brandPrimary} />
    </Pressable>
  );
  return (
    <View style={styles.stepper} role="group" aria-label={label}>
      <Text style={styles.small}>{label}</Text>
      <View style={styles.stepRow}>
        {button(-STEP, "minus")}
        <Text style={styles.time} testID={`${testID}-value`} aria-live="polite">
          {value}
        </Text>
        {button(STEP, "plus")}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  label: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  band: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: c.brandTertiary,
  },
  bandText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.lg, color: c.onBrandTertiary, paddingVertical: spacing.sm },
  remove: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  box: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderStrong },
  times: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
  stepper: { gap: spacing.xs },
  stepRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  step: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceSecondary,
  },
  time: { minWidth: 50, textAlign: "center", fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "600", color: c.onSurface },
}));
