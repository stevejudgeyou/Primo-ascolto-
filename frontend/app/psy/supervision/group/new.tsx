// Step 13: il supervisore crea un incontro di supervisione di gruppo.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { Chips } from "@/src/components/chips";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { Problems, Spot, useMissing } from "@/src/components/missing";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { Group, SupMode, handlePsyError } from "@/src/supervision";
import { fontSize, fonts, makeStyles, spacing } from "@/src/theme";

// "GG/MM/AAAA" + "HH:MM" nell'ora del telefono → data ISO
function toIso(day: string, time: string): string | null {
  const d = day.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const t = time.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!d || !t) return null;
  const date = new Date(Number(d[3]), Number(d[2]) - 1, Number(d[1]), Number(t[1]), Number(t[2]));
  return isNaN(date.getTime()) || date.getDate() !== Number(d[1]) ? null : date.toISOString();
}

const num = (v: string, max: number) => Math.min(max, Number(v.replace(/\D/g, "")) || 0);

export default function NewGroup() {
  const styles = useScreenStyles();
  const form = useFormStyles();
  const own = useStyles();
  const [themes, setThemes] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [mode, setMode] = useState<SupMode>("online");
  const [city, setCity] = useState("");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(120);
  const [max, setMax] = useState(6);
  const [fee, setFee] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ themes: string[] }>("/psy/options")
      .then((o) => setThemes(o.themes))
      .catch((e) => handlePsyError(e, setError));
  }, []);

  const startsAt = toIso(day, time);
  const problems: Problems = [];
  if (title.trim().length < 3) problems.push(["title", "Scrivi un titolo di almeno 3 lettere."]);
  if (!chosen.length) problems.push(["themes", "Scegli almeno un tema."]);
  if (mode === "di persona" && !city.trim()) problems.push(["city", "Scrivi la città."]);
  if (!toIso(day, "12:00")) problems.push(["day", "Scrivi il giorno così: 20/01/2027."]);
  if (!toIso("01/01/2027", time)) problems.push(["time", "Scrivi l'ora così: 18:30."]);
  if (max < 2) problems.push(["max", "Almeno 2 posti."]);
  const missing = useMissing(problems);

  async function create() {
    if (!missing.check()) return;
    setBusy(true);
    setError("");
    try {
      const g = await api<Group>("/psy/supervision/groups", {
        method: "POST",
        auth: "psy",
        body: {
          title,
          description,
          themes: chosen,
          mode,
          city: mode === "di persona" ? city : null,
          starts_at: startsAt,
          duration_min: duration,
          max_participants: max,
          fee_eur: fee,
        },
      });
      router.replace({ pathname: "/psy/supervision/group/[id]", params: { id: g.id } });
    } catch (e) {
      handlePsyError(e, setError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root} testID="sup-group-new-screen">
      <TopBar testID="sup-group-new-topbar" />
      <KeyboardAwareScrollView {...missing.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>SUPERVISIONE DI GRUPPO</Text>
        <Text {...h1} style={styles.title}>Conduci un gruppo</Text>
        <Spot missing={missing} id="title">
          <Field label="Titolo">
            <TextInput testID="sup-group-title-input" value={title} onChangeText={setTitle} maxLength={120} style={form.input} />
          </Field>
        </Spot>
        <Field label="Descrizione (facoltativa)">
          <TextInput
            testID="sup-group-description-input"
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={1000}
            style={[form.input, { minHeight: 96, textAlignVertical: "top" }]}
          />
        </Field>
        <Spot missing={missing} id="themes">
          <Field label="Temi (fino a 5)">
            <Chips
              items={themes.map((t) => ({ value: t, label: t }))}
              isOn={(v) => chosen.includes(v)}
              onPress={(v) => setChosen(chosen.includes(v) ? chosen.filter((x) => x !== v) : chosen.length < 5 ? [...chosen, v] : chosen)}
              testID="sup-group-themes"
            />
          </Field>
        </Spot>
        <Field label="Come">
          <Chips
            items={[
              { value: "online", label: "Online" },
              { value: "di persona", label: "Di persona" },
            ]}
            isOn={(v) => mode === v}
            onPress={(v) => setMode(v as SupMode)}
            testID="sup-group-mode"
          />
        </Field>
        {mode === "di persona" ? (
          <Spot missing={missing} id="city">
            <Field label="Città">
              <TextInput testID="sup-group-city-input" value={city} onChangeText={setCity} maxLength={60} style={form.input} />
            </Field>
          </Spot>
        ) : null}
        <View style={own.row}>
          <View style={{ flex: 3 }}>
            <Spot missing={missing} id="day">
              <Field label="Giorno (GG/MM/AAAA)">
                <TextInput testID="sup-group-day-input" value={day} onChangeText={setDay} placeholder="20/01/2027" keyboardType="numbers-and-punctuation" style={form.input} />
              </Field>
            </Spot>
          </View>
          <View style={{ flex: 2 }}>
            <Spot missing={missing} id="time">
              <Field label="Ora">
                <TextInput testID="sup-group-time-input" value={time} onChangeText={setTime} placeholder="18:30" keyboardType="numbers-and-punctuation" style={form.input} />
              </Field>
            </Spot>
          </View>
        </View>
        <View style={own.row}>
          <View style={{ flex: 1 }}>
            <Field label="Durata (min)">
              <TextInput testID="sup-group-duration-input" value={String(duration)} onChangeText={(v) => setDuration(num(v, 240))} keyboardType="number-pad" style={form.input} />
            </Field>
          </View>
          <View style={{ flex: 1 }}>
            <Spot missing={missing} id="max">
              <Field label="Posti (2-8)">
                <TextInput testID="sup-group-max-input" value={String(max)} onChangeText={(v) => setMax(num(v, 8))} keyboardType="number-pad" style={form.input} />
              </Field>
            </Spot>
          </View>
          <View style={{ flex: 1 }}>
            <Field label="€ a persona">
              <TextInput testID="sup-group-fee-input" value={String(fee)} onChangeText={(v) => setFee(num(v, 1000))} keyboardType="number-pad" style={form.input} />
            </Field>
          </View>
        </View>
        <Text style={own.hint}>
          A ogni partecipante si aggiunge la quota del servizio di 6 € (solo indicata finché non ci sono i pagamenti in app). Nel gruppo non si
          condividono dati che rendono riconoscibili i pazienti.
        </Text>
        <ErrorText testID="sup-group-new-error" message={error} />
      </KeyboardAwareScrollView>
      <Footer>
        <PrimaryButton testID="sup-group-create-button" label="Crea il gruppo" loading={busy} onPress={create} />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", gap: spacing.md },
  hint: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 20, color: c.muted },
}));
