// Step 8: il profilo dello psicologo (usato in registrazione e in "Il mio profilo").
import Feather from "@react-native-vector-icons/feather";
import { cloneElement, isValidElement, ReactNode } from "react";
import { Pressable, Text, TextInput, TextInputProps, View } from "react-native";

import { h2 } from "@/src/a11y";
import { Missing, Problems, Spot } from "@/src/components/missing";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export type PsyMode = "online" | "di persona";
export type PsyProfile = {
  name: string;
  gender: "donna" | "uomo" | null;
  albo_number: string;
  albo_region: string | null;
  themes: string[];
  modes: PsyMode[];
  city: string;
  fee: string;
  bio: string;
  psychotherapist: boolean;
};
export type PsyOptions = { themes: string[]; regions: string[]; min_password: number };

export const EMPTY_PROFILE: PsyProfile = {
  name: "",
  gender: null,
  albo_number: "",
  albo_region: null,
  themes: [],
  modes: [],
  city: "",
  fee: "",
  bio: "",
  psychotherapist: false,
};
const MAX_THEMES = 10;

/** Che cosa manca nel profilo, nell'ordine della pagina (vedi missing.tsx). */
export function profileProblems(p: PsyProfile): Problems {
  const out: Problems = [];
  const fee = Number(p.fee);
  if (p.name.trim().length < 2) out.push(["name", "Scrivi il tuo nome e cognome."]);
  if (!p.gender) out.push(["gender", "Scegli una delle due voci."]);
  if (!p.albo_number.trim()) out.push(["albo_number", "Scrivi il numero di iscrizione."]);
  if (!p.albo_region) out.push(["albo_region", "Scegli il tuo Ordine regionale."]);
  if (!p.themes.length) out.push(["themes", "Scegli almeno un tema."]);
  if (!p.modes.length) out.push(["modes", "Scegli come lavori."]);
  if (p.modes.includes("di persona") && !p.city.trim()) out.push(["city", "Scrivi la città in cui ricevi."]);
  if (!p.fee.trim() || !Number.isInteger(fee) || fee < 0 || fee > 1000) out.push(["fee", "Scrivi la tariffa, da 0 a 1000 euro."]);
  return out;
}

export function profileBody(p: PsyProfile) {
  return {
    name: p.name.trim(),
    gender: p.gender,
    albo_number: p.albo_number.trim(),
    albo_region: p.albo_region,
    themes: p.themes,
    modes: p.modes,
    city: p.modes.includes("di persona") ? p.city.trim() : null,
    fee_eur: Number(p.fee),
    bio: p.bio.trim(),
    psychotherapist: p.psychotherapist,
  };
}

export function profileFromApi(d: any): PsyProfile {
  return {
    name: d.name ?? "",
    gender: d.gender ?? null,
    albo_number: d.albo_number ?? "",
    albo_region: d.albo_region ?? null,
    themes: d.themes ?? [],
    modes: d.modes ?? [],
    city: d.city ?? "",
    fee: d.fee_eur != null ? String(d.fee_eur) : "",
    bio: d.bio ?? "",
    psychotherapist: d.psychotherapist ?? false,
  };
}

export function PsyProfileForm({
  value,
  onChange,
  options,
  missing,
}: {
  value: PsyProfile;
  onChange: (p: PsyProfile) => void;
  options: PsyOptions;
  missing: Missing;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const set = (patch: Partial<PsyProfile>) => onChange({ ...value, ...patch });
  const toggle = <T,>(list: T[], item: T, max = 99) =>
    list.includes(item) ? list.filter((x) => x !== item) : list.length < max ? [...list, item] : list;

  return (
    <View style={{ gap: spacing.md }}>
      <Text {...h2} style={styles.section}>Chi sei</Text>
      <Spot missing={missing} id="name">
        <Field label="Nome e cognome, come vuoi che appaia">
          <TextInput
            testID="psy-name-input"
            value={value.name}
            onChangeText={(name) => set({ name })}
            placeholder="Es. Dott.ssa Maria Rossi"
            placeholderTextColor={colors.muted}
            maxLength={80}
            style={styles.input}
          />
        </Field>
      </Spot>
      <Spot missing={missing} id="gender">
        <Chips
          testID="psy-gender"
          label="Psicologa o psicologo"
          items={[
            { value: "donna", label: "Psicologa" },
            { value: "uomo", label: "Psicologo" },
          ]}
          isOn={(v) => value.gender === v}
          onPress={(v) => set({ gender: v as "donna" | "uomo" })}
        />
      </Spot>

      <Text {...h2} style={styles.section}>Iscrizione all&apos;Albo</Text>
      <Text style={styles.small}>La controlliamo a mano prima di proporti alle persone.</Text>
      <Spot missing={missing} id="albo_number">
        <Field label="Numero di iscrizione">
          <TextInput
            testID="psy-albo-number-input"
            value={value.albo_number}
            onChangeText={(albo_number) => set({ albo_number })}
            placeholderTextColor={colors.muted}
            autoCapitalize="characters"
            maxLength={20}
            style={styles.input}
          />
        </Field>
      </Spot>
      <Text style={styles.label}>Ordine regionale</Text>
      <Spot missing={missing} id="albo_region" above>
        <Chips
          testID="psy-region"
          label="Ordine regionale"
          items={options.regions.map((r) => ({ value: r, label: r }))}
          isOn={(v) => value.albo_region === v}
          onPress={(v) => set({ albo_region: v })}
        />
      </Spot>
      <Text style={styles.label}>Sei anche psicoterapeuta?</Text>
      <Text style={styles.small}>Se sì, lo controlliamo sull&apos;Albo. Solo dopo lo mostriamo alle persone.</Text>
      <Chips
        testID="psy-psychotherapist"
        label="Sei anche psicoterapeuta?"
        items={[
          { value: "no", label: "No" },
          { value: "si", label: "Sì" },
        ]}
        isOn={(v) => value.psychotherapist === (v === "si")}
        onPress={(v) => set({ psychotherapist: v === "si" })}
      />

      <Text {...h2} style={styles.section}>Di cosa ti occupi</Text>
      <Text style={styles.small}>Fino a {MAX_THEMES} temi. Servono per proporti alle persone giuste.</Text>
      <Spot missing={missing} id="themes" above>
        <Chips
          testID="psy-theme"
          label="Di cosa ti occupi"
          items={options.themes.map((t) => ({ value: t, label: t }))}
          isOn={(v) => value.themes.includes(v)}
          onPress={(v) => set({ themes: toggle(value.themes, v, MAX_THEMES) })}
        />
      </Spot>

      <Text {...h2} style={styles.section}>Come lavori</Text>
      <Spot missing={missing} id="modes">
        <Chips
          testID="psy-mode"
          label="Come lavori"
          items={[
            { value: "online", label: "Online" },
            { value: "di persona", label: "Di persona" },
          ]}
          isOn={(v) => value.modes.includes(v as PsyMode)}
          onPress={(v) => set({ modes: toggle(value.modes, v as PsyMode) })}
        />
      </Spot>
      {value.modes.includes("di persona") ? (
      <Spot missing={missing} id="city">
        <Field label="Città in cui ricevi">
          <TextInput
            testID="psy-city-input"
            value={value.city}
            onChangeText={(city) => set({ city })}
            placeholderTextColor={colors.muted}
            maxLength={60}
            autoCapitalize="words"
            style={styles.input}
          />
        </Field>
      </Spot>
      ) : null}
      <Spot missing={missing} id="fee">
        <Field label="Tariffa a seduta (€)">
          <TextInput
            testID="psy-fee-input"
            value={value.fee}
            onChangeText={(v) => set({ fee: v.replace(/[^0-9]/g, "") })}
            keyboardType="number-pad"
            maxLength={4}
            style={styles.input}
          />
        </Field>
      </Spot>
      <Field label="Due righe su di te (facoltativo)">
        <TextInput
          testID="psy-bio-input"
          value={value.bio}
          onChangeText={(bio) => set({ bio })}
          multiline
          maxLength={600}
          style={[styles.input, { minHeight: 96, paddingTop: spacing.md, textAlignVertical: "top" }]}
        />
      </Field>
    </View>
  );
}

/** Etichetta e campo: il lettore di schermo legge l'etichetta come nome del campo. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={styles.label}>{label}</Text>
      {isValidElement<TextInputProps>(children) && children.type === TextInput ? (
        cloneElement(children, { "aria-label": label })
      ) : (
        <View role="group" aria-label={label}>
          {children}
        </View>
      )}
    </View>
  );
}

export function Chips({
  items,
  isOn,
  onPress,
  label,
  testID,
}: {
  items: { value: string; label: string }[];
  label?: string; // a cosa si riferiscono le scelte, per il lettore di schermo
  isOn: (v: string) => boolean;
  onPress: (v: string) => void;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.chips} testID={testID} role={label ? "group" : undefined} aria-label={label}>
      {items.map((it) => {
        const on = isOn(it.value);
        return (
          <Pressable
            key={it.value}
            testID={`${testID}-${it.value.replace(/[\s']+/g, "-")}`}
            accessibilityRole="checkbox"
            aria-checked={on}
            onPress={() => onPress(it.value)}
            style={[styles.chip, on && styles.chipOn]}
          >
            {on ? <Feather name="check" size={14} color={colors.onBrandPrimary} /> : null}
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const useStyles = makeStyles((c) => ({
  section: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface, marginTop: spacing.lg },
  label: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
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
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  chipOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.onSurface },
  chipTextOn: { color: c.onBrandPrimary, fontWeight: "600" },
}));
