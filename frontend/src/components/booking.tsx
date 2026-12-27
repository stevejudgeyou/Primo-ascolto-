// Il primo incontro: tipi, frasi e pezzi comuni a persona e psicologo (server: backend/booking.py).
// Giorni e ore arrivano già scritti dal server nell'ora italiana: il telefono può avere un altro fuso orario.
import Feather from "@react-native-vector-icons/feather";
import { useState } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";

import { API_BASE, api } from "@/src/api";
import { ErrorText } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export type MeetingMode = "online" | "di persona";
export type BookingStatus = "none" | "proposed" | "booked" | "asked" | "cancelled" | "past";
export type Slot = { id: string; label: string; mode: MeetingMode };
export type BookingSummary = { status: BookingStatus; label: string | null; mode: MeetingMode | null; by: "person" | "psy"; soon: string | null; previous_label: string | null };

export type Booking = {
  status: BookingStatus;
  rev: string | null;
  // mancano se lo psicologo non ha ancora proposto niente
  by?: "person" | "psy";
  slots?: Slot[];
  label?: string | null;
  soon?: string | null; // "oggi alle 15:30" o "domani alle 15:30"
  mode?: MeetingMode | null;
  previous_label?: string | null;
  can_change?: boolean;
  minutes?: number;
  fee_eur?: number;
  place?: string | null;
  online_info?: string | null;
};
export type PersonBooking = Booking & {
  psychologist_name: string;
  psychologist_available: boolean;
  free_to_change: boolean; // dopo una disdetta può scegliere subito un altro psicologo
  identity_shared: boolean;
  has_identity: boolean;
};
export type PsyBooking = Booking & {
  alias: string;
  wanted_hours: string[];
  wanted_mode: "online" | "di persona" | "indifferente" | null;
  form: {
    modes: MeetingMode[];
    minutes: number;
    fee_eur: number;
    max_fee_eur: number | null;
    place: string;
    online_info: string;
    max_slots: number;
    max_days: number;
  };
};

export const modeLabel = (m?: MeetingMode | null) => (m === "di persona" ? "di persona" : "online");
export const feeLabel = (eur?: number) => (eur ? `${eur} €` : "gratuito");

/** Una riga che dice a che punto è, per la persona. null = niente da dire. */
export function personLine(b: PersonBooking): string | null {
  const name = b.psychologist_name;
  if (b.status === "proposed") return `${name} ti ha proposto ${b.previous_label ? "nuovi orari" : "gli orari per il primo incontro"}: scegline uno`;
  if (b.status === "booked") return `Il tuo incontro: ${b.label}, ${modeLabel(b.mode)}`;
  if (b.status === "asked") return "Hai chiesto altri orari: ti avviseremo qui quando arrivano";
  if (b.status === "cancelled") {
    if (b.by === "person") return "Hai disdetto l'incontro";
    return b.previous_label ? `${name} ha disdetto l'incontro di ${b.previous_label}` : `${name} ha ritirato gli orari proposti`;
  }
  return null;
}

/** La stessa riga per lo psicologo. */
export function psyLine(b: Booking | BookingSummary): string {
  if (b.status === "proposed") return "Orari inviati: la persona deve ancora scegliere";
  if (b.status === "booked") return `Incontro: ${b.label}, ${modeLabel(b.mode)}`;
  if (b.status === "asked") return "La persona chiede altri orari";
  if (b.status === "cancelled") {
    if (!b.previous_label) return "Hai ritirato gli orari proposti";
    return b.by === "person" ? `La persona ha disdetto l'incontro di ${b.previous_label}` : `Hai disdetto l'incontro di ${b.previous_label}`;
  }
  if (b.status === "past") return `L'incontro è stato ${b.label}`;
  return "Proponi gli orari per il primo incontro";
}

/** Il riquadro da toccare che porta alla schermata dell'incontro. `todo`: tocca a chi guarda fare qualcosa. */
export function BookingLink({ text, todo, onPress, testID }: { text: string; todo?: boolean; onPress: () => void; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={[styles.link, todo && styles.linkTodo]}>
      <Feather name="calendar" size={18} color={colors.onSurface} />
      <Text style={styles.linkText}>{text}</Text>
      <Feather name="chevron-right" size={18} color={colors.brandPrimary} />
    </Pressable>
  );
}

/** Durata, prezzo, luogo. `modes`: i tipi di incontro di cui si parla qui. `open`: anche il bottone per collegarsi. */
export function MeetingDetails({ b, modes, person, open }: { b: Booking; modes: MeetingMode[]; person?: boolean; open?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const link = open && modes.includes("online") ? b.online_info?.match(/https:\/\/[^\s<>"']+/)?.[0] : null;
  return (
    <View style={{ gap: spacing.sm }} testID="booking-details">
      <Row icon="clock" text={`${b.minutes} minuti`} />
      <Row icon="tag" text={b.fee_eur ? `${feeLabel(b.fee_eur)}. ${person ? "Si paga allo psicologo, non nell'app." : "La persona paga te, non l'app."}` : "Gratuito"} />
      {modes.includes("di persona") ? <Row icon="map-pin" text={b.place ?? ""} /> : null}
      {modes.includes("online") ? (
        <Row icon="video" text={b.online_info || (person ? "Online: lo psicologo ti scriverà in chat come collegarti." : "Online: scrivi in chat come collegarsi.")} />
      ) : null}
      {link ? (
        <Pressable testID="booking-open-link" accessibilityRole="link" onPress={() => Linking.openURL(link)} style={styles.open}>
          <Feather name="external-link" size={16} color={colors.brandPrimary} />
          <Text style={styles.openText}>Apri il collegamento</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Row({ icon, text }: { icon: "clock" | "tag" | "map-pin" | "video"; text: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Feather name={icon} size={18} color={colors.muted} style={{ marginTop: 1 }} />
      <Text selectable style={styles.rowText}>{text}</Text>
    </View>
  );
}

/** L'incontro fissato, ben in vista. `calendar`: l'indirizzo per chiedere al server il file del calendario. */
export function MeetingCard({ b, person, calendar }: { b: Booking; person?: boolean; calendar: string }) {
  const styles = useStyles();
  return (
    <View style={styles.card} testID="booking-card">
      {b.soon ? <Text style={styles.soon} testID="booking-soon">{b.soon[0].toUpperCase() + b.soon.slice(1)}</Text> : null}
      <Text style={styles.when}>{b.label}</Text>
      <Text style={styles.small}>Ora italiana, {modeLabel(b.mode)}</Text>
      <MeetingDetails b={b} modes={[b.mode ?? "online"]} person={person} open />
      {b.can_change ? <CalendarButton path={calendar} auth={person ? true : "psy"} /> : null}
    </View>
  );
}

/** Mette l'incontro nel calendario del telefono, con un titolo che non dice di che si tratta. */
function CalendarButton({ path, auth }: { path: string; auth: true | "psy" }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    setBusy(true);
    setError("");
    try {
      const url = `${API_BASE}${(await api<{ path: string }>(path, { method: "POST", auth })).path}`;
      // Sul web il file si scarica senza lasciare la pagina e senza finestre nuove, che il telefono può bloccare
      if (Platform.OS === "web") window.location.assign(url);
      else await Linking.openURL(url);
      setDone(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View>
      <Pressable testID="booking-calendar-button" accessibilityRole="button" disabled={busy} onPress={add} style={styles.open}>
        <Feather name="calendar" size={16} color={colors.brandPrimary} />
        <Text style={styles.openText}>Aggiungi al calendario</Text>
      </Pressable>
      <Text style={styles.note} testID="booking-calendar-note">
        {done
          ? "Apri il file \"appuntamento\" per salvarlo nel calendario. Se l'incontro cambia, dovrai aggiornarlo tu."
          : "Nel calendario comparirà solo \"Appuntamento\": nessun nome e nessun dettaglio."}
      </Text>
      <ErrorText testID="booking-calendar-error" message={error} />
    </View>
  );
}

/** Il promemoria di oggi o domani, in cima alla home e alle richieste. */
export function SoonCard({ text, onPress, testID }: { text: string; onPress: () => void; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={[styles.link, styles.linkTodo]}>
      <Feather name="clock" size={18} color={colors.onSurface} />
      <Text style={[styles.linkText, styles.soonText]}>{text}</Text>
      <Feather name="chevron-right" size={18} color={colors.brandPrimary} />
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
  },
  linkTodo: { backgroundColor: c.brandTertiary, borderColor: c.brandTertiary },
  linkText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  soonText: { fontWeight: "600" },
  soon: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.brandPrimary },
  note: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onBrandTertiary },
  row: { flexDirection: "row", gap: spacing.md },
  rowText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  open: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  openText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
  card: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.brandTertiary },
  when: { fontFamily: fonts.display, fontSize: fontSize["2xl"], lineHeight: 32, color: c.onSurface },
  small: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onBrandTertiary, marginBottom: spacing.xs },
}));
