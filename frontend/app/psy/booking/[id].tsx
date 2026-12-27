// Il primo incontro, dalla parte dello psicologo: propone gli orari, li cambia o disdice.
import Feather from "@react-native-vector-icons/feather";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1, h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { MeetingCard, MeetingDetails, MeetingMode, modeLabel, PsyBooking, psyLine } from "@/src/components/booking";
import { Chips } from "@/src/components/chips";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { handlePsyError } from "@/src/supervision";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type NewSlot = { day: string; time: string; mode: MeetingMode };
const DAYS_STEP = 14;

const pad = (n: number) => String(n).padStart(2, "0");

/** I prossimi giorni, da oggi: "2027-01-11". */
function nextDays(count: number): string[] {
  const t = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + i);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

function dayLabel(day: string, long?: boolean) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("it-IT", long ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "short", day: "numeric", month: "short" });
}

/** "9", "9.30", "15:30" -> "15:30". null se non è un orario. */
function cleanTime(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})(?:[:.,](\d{2}))?$/);
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return null;
  return `${pad(Number(m[1]))}:${m[2] ?? "00"}`;
}

export default function PsyBookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useScreenStyles();
  const own = useStyles();
  const form = useFormStyles();
  const { colors } = useTheme();
  const [b, setB] = useState<PsyBooking | null>(null);
  const [editing, setEditing] = useState(false); // cambia orari già inviati o sposta un incontro fissato
  const [cancelling, setCancelling] = useState(false);
  const [slots, setSlots] = useState<NewSlot[]>([]);
  const [days, setDays] = useState(DAYS_STEP);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState("");
  const [mode, setMode] = useState<MeetingMode>("online");
  const [minutes, setMinutes] = useState("");
  const [fee, setFee] = useState("");
  const [place, setPlace] = useState("");
  const [onlineInfo, setOnlineInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slotError, setSlotError] = useState("");

  const load = useCallback(
    (fill: boolean) =>
      api<PsyBooking>(`/psy/requests/${id}/booking`, { auth: "psy" })
        .then((d) => {
          setB(d);
          if (!fill) return;
          setMode(d.wanted_mode && d.wanted_mode !== "indifferente" && d.form.modes.includes(d.wanted_mode) ? d.wanted_mode : d.form.modes[0]);
          setMinutes(String(d.form.minutes));
          setFee(String(d.form.fee_eur));
          setPlace(d.form.place);
          setOnlineInfo(d.form.online_info);
        })
        .catch((e) => handlePsyError(e, setError)),
    [id],
  );

  useFocusEffect(
    useCallback(() => {
      load(true);
    }, [load]),
  );

  function addSlot() {
    setSlotError("");
    const t = cleanTime(time);
    if (!day) return setSlotError("Scegli prima il giorno.");
    if (!t) return setSlotError("Scrivi l'ora, per esempio 15:30.");
    if (slots.some((s) => s.day === day && s.time === t)) return setSlotError("Questo orario c'è già.");
    setSlots([...slots, { day, time: t, mode }].sort((x, y) => (x.day + x.time).localeCompare(y.day + y.time)));
    setTime("");
    setError("");
  }

  function pickDay(v: string) {
    setDay(v);
    setSlotError("");
  }

  const inPerson = slots.some((s) => s.mode === "di persona");
  const online = slots.some((s) => s.mode === "online");

  async function send() {
    if (!b) return;
    setError("");
    if (!slots.length) return setError("Aggiungi almeno un orario.");
    if (Number(minutes) < 15 || Number(minutes) > 240) return setError("La durata va da 15 a 240 minuti.");
    if (!fee.trim()) return setError("Scrivi il prezzo. Se è gratuito, scrivi 0.");
    if (inPerson && place.trim().length < 5) return setError("Scrivi l'indirizzo per gli incontri di persona.");
    await post("", { slots, minutes: Number(minutes), fee_eur: Number(fee), place: inPerson ? place : null, online_info: online ? onlineInfo : null });
  }

  async function post(path: "" | "/cancel", body: object = {}) {
    if (!b) return;
    setBusy(true);
    setError("");
    try {
      setB(await api<PsyBooking>(`/psy/requests/${id}/booking${path}`, { method: "POST", auth: "psy", body: { rev: b.rev, ...body } }));
      setSlots([]);
      setDay(null);
      setEditing(false);
      setCancelling(false);
    } catch (e) {
      await handlePsyError(e, setError);
      setCancelling(false);
      load(false); // la persona può aver appena scelto o disdetto: si rivede la situazione vera
    } finally {
      setBusy(false);
    }
  }

  if (!b) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="psy-booking-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  const booked = b.status === "booked";
  const running = booked && !b.can_change; // l'incontro è in corso
  const showForm = !cancelling && !running && (editing || !["proposed", "booked"].includes(b.status));
  const max = b.form.max_slots;

  return (
    <View style={styles.root} testID={`psy-booking-${b.status}`}>
      <TopBar testID="psy-booking-topbar" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>{b.alias.toUpperCase()}</Text>
        <Text {...h1} style={styles.title}>
          {editing ? (booked ? "Sposta l'incontro" : "Cambia gli orari") : booked || b.status === "past" ? "L'incontro" : b.status === "proposed" ? "Orari inviati" : "Proponi gli orari"}
        </Text>
        {b.status === "none" ? (
          <Text style={styles.body}>Proponi alcuni orari per il primo incontro: la persona ne sceglie uno e lo vedrete tutti e due qui.</Text>
        ) : !booked && !editing ? (
          <Text style={styles.body} testID="psy-booking-line">{b.status === "proposed" ? "La persona deve ancora scegliere" : psyLine(b)}.</Text>
        ) : null}
        {b.status === "cancelled" && b.by === "person" ? (
          <Text style={own.hint}>Puoi proporre orari nuovi. Se la disdetta ti preoccupa, scrivi alla persona in chat.</Text>
        ) : null}
        {booked && b.previous_label && !editing ? <Text style={styles.body}>La persona l&apos;ha spostato: prima era {b.previous_label}.</Text> : null}
        {booked ? <MeetingCard b={b} calendar={`/psy/requests/${id}/booking/calendar-link`} /> : null}
        {b.status === "proposed" && !editing ? (
          <View style={own.box}>
            {(b.slots ?? []).map((s) => (
              <Text key={s.id} style={own.slotText}>
                {s.label}, {modeLabel(s.mode)}
              </Text>
            ))}
            {b.slots?.length ? <MeetingDetails b={b} modes={b.slots.map((s) => s.mode)} /> : <Text style={own.hint}>Gli orari proposti sono passati: inviane di nuovi.</Text>}
          </View>
        ) : null}
        {editing && booked ? (
          <Text style={own.warn} testID="psy-booking-move-warning">
            Appena invii i nuovi orari, l&apos;incontro di {b.label} non vale più. Se manca poco, avvisa la persona anche per telefono: il numero è
            nei suoi dati, in chat.
          </Text>
        ) : null}
        {cancelling ? (
          <Text style={own.warn} testID="psy-booking-cancel-warning">
            {booked
              ? `Vuoi disdire l'incontro di ${b.label}? Se manca poco, avvisa la persona anche per telefono: il numero è nei suoi dati, in chat.`
              : "Vuoi ritirare gli orari? La persona non potrà più sceglierli."}
          </Text>
        ) : null}

        {showForm ? (
          <>
            <Text {...h2} style={form.section}>Aggiungi un orario</Text>
            {b.wanted_hours.length ? (
              <Text style={own.hint} testID="psy-booking-wanted-hours">Quando può la persona: {b.wanted_hours.join(", ")}.</Text>
            ) : null}
            <Field label="Giorno">
              <Chips items={nextDays(days).map((d) => ({ value: d, label: dayLabel(d) }))} isOn={(v) => day === v} onPress={pickDay} testID="psy-booking-day" />
            </Field>
            {days < b.form.max_days ? (
              <Pressable testID="psy-booking-more-days" accessibilityRole="button" onPress={() => setDays(Math.min(b.form.max_days, days + DAYS_STEP))} style={own.more}>
                <Text style={own.moreText}>Vedi altri giorni</Text>
              </Pressable>
            ) : null}
            <Field label="Ora di inizio (ora italiana)">
              <TextInput
                testID="psy-booking-time"
                value={time}
                onChangeText={(v) => {
                  setTime(v);
                  setSlotError("");
                }}
                onSubmitEditing={addSlot}
                placeholder="15:30"
                placeholderTextColor={colors.muted}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                style={form.input}
              />
            </Field>
            {b.form.modes.length > 1 ? (
              <Field label="Come">
                <Chips
                  items={b.form.modes.map((m) => ({ value: m, label: m === "online" ? "Online" : "Di persona" }))}
                  isOn={(v) => mode === v}
                  onPress={(v) => setMode(v as MeetingMode)}
                  testID="psy-booking-mode"
                />
              </Field>
            ) : null}
            {b.wanted_mode && b.wanted_mode !== "indifferente" ? (
              <Text style={own.hint}>La persona ha chiesto incontri {b.wanted_mode === "online" ? "online" : "di persona"}.</Text>
            ) : null}
            <ErrorText testID="psy-booking-slot-error" message={slotError} />
            {slots.length < max ? (
              <PrimaryButton testID="psy-booking-add" label="Aggiungi questo orario" variant="ghost" onPress={addSlot} />
            ) : (
              <Text style={own.hint}>Puoi proporre fino a {max} orari alla volta.</Text>
            )}

            {slots.length ? (
              <>
                <Text {...h2} style={form.section}>Gli orari che proponi</Text>
                {slots.map((s, i) => (
                  <View key={s.day + s.time} style={own.slot} testID={`psy-booking-slot-${i}`}>
                    <Text style={own.slotText}>
                      {dayLabel(s.day, true)}, ore {s.time}, {modeLabel(s.mode)}
                    </Text>
                    <Pressable
                      testID={`psy-booking-remove-${i}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Togli ${dayLabel(s.day, true)}, ore ${s.time}`}
                      onPress={() => setSlots(slots.filter((x) => x !== s))}
                      style={own.remove}
                    >
                      <Feather name="x" size={20} color={colors.muted} />
                    </Pressable>
                  </View>
                ))}
                <View style={own.pair}>
                  <View style={{ flex: 1 }}>
                    <Field label="Prezzo (€)">
                      <TextInput testID="psy-booking-fee" value={fee} onChangeText={(v) => setFee(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={4} style={form.input} />
                    </Field>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field label="Durata (minuti)">
                      <TextInput testID="psy-booking-minutes" value={minutes} onChangeText={(v) => setMinutes(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={3} style={form.input} />
                    </Field>
                  </View>
                </View>
                <Text style={own.hint}>
                  Scrivi 0 se è gratuito.
                  {b.form.max_fee_eur != null ? ` Al massimo ${b.form.max_fee_eur} €: è la tariffa che la persona ha visto quando ti ha scelto.` : ""} Il
                  pagamento avviene tra voi, non nell&apos;app.
                </Text>
                {inPerson ? (
                  <Field label="Indirizzo dello studio">
                    <TextInput testID="psy-booking-place" value={place} onChangeText={setPlace} maxLength={160} placeholder="Via, numero e città" placeholderTextColor={colors.muted} style={form.input} />
                  </Field>
                ) : null}
                {online ? (
                  <Field label="Come collegarsi (facoltativo, puoi scriverlo dopo in chat)">
                    <TextInput testID="psy-booking-online" value={onlineInfo} onChangeText={setOnlineInfo} maxLength={300} autoCapitalize="none" placeholder="Es. il link della videochiamata" placeholderTextColor={colors.muted} style={form.input} />
                  </Field>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
      </KeyboardAwareScrollView>
      <Footer>
        <ErrorText testID="psy-booking-error" message={error} />
        {cancelling ? (
          <>
            <PrimaryButton testID="psy-booking-cancel-confirm" label={booked ? "Sì, disdici" : "Sì, ritira gli orari"} loading={busy} onPress={() => post("/cancel")} />
            <PrimaryButton testID="psy-booking-back" label="No, torna indietro" variant="ghost" onPress={() => setCancelling(false)} />
          </>
        ) : showForm ? (
          <>
            <PrimaryButton
              testID="psy-booking-send"
              label={slots.length > 1 ? `Invia ${slots.length} orari` : "Invia gli orari"}
              loading={busy}
              onPress={send}
            />
            {editing ? <PrimaryButton testID="psy-booking-back" label="Torna indietro" variant="ghost" onPress={() => setEditing(false)} /> : null}
          </>
        ) : running ? (
          <Text style={own.hint}>L&apos;incontro è iniziato.</Text>
        ) : (
          <>
            <PrimaryButton testID="psy-booking-edit" label={booked ? "Sposta l'incontro" : "Cambia gli orari"} variant="ghost" onPress={() => setEditing(true)} />
            <PrimaryButton testID="psy-booking-cancel" label={booked ? "Disdici" : "Ritira gli orari"} variant="link" onPress={() => setCancelling(true)} />
          </>
        )}
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  hint: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  warn: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface, padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.warm },
  box: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.surfaceTertiary },
  more: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  moreText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
  slot: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  slotText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 22, color: c.onSurface },
  remove: { width: 48, height: 52, alignItems: "center", justifyContent: "center" },
  pair: { flexDirection: "row", gap: spacing.md },
}));
