// Il secondo codice del pannello: inserirlo, collegare un telefono, conservare i codici di riserva.
import Feather from "@react-native-vector-icons/feather";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Text, TextInput, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { h1, h2 } from "@/src/a11y";
import { ApiError, api } from "@/src/api";
import { ShortPage, useWide } from "@/src/components/desktop";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles } from "@/src/components/psy-screen-styles";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const PLAY_STORE = "https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2";

export type Session = { token: string; email: string; recovery_codes_left: number };

/** Il codice di 6 cifre dell'app, oppure (`recovery`) uno di riserva. */
export function CodeField({ value, onChange, onSubmit, recovery }: { value: string; onChange: (v: string) => void; onSubmit: () => void; recovery?: boolean }) {
  const form = useFormStyles();
  const styles = useStyles();
  return (
    <Field label={recovery ? "Codice di riserva" : "Codice di 6 cifre"}>
      <TextInput
        key={recovery ? "recovery" : "code"}
        testID="admin-code-input"
        accessibilityLabel={recovery ? "Codice di riserva" : "Codice di 6 cifre"}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        inputMode={recovery ? "text" : "numeric"}
        autoComplete={recovery ? "off" : "one-time-code"}
        autoCapitalize={recovery ? "characters" : "none"}
        autoCorrect={false}
        maxLength={recovery ? 14 : 7}
        style={[form.input, styles.codeInput]}
      />
    </Field>
  );
}

export function codeReady(code: string, recovery?: boolean) {
  return code.replace(/[^0-9a-z]/gi, "").length === (recovery ? 10 : 6);
}

export const codeMissing = (recovery?: boolean) => (recovery ? "Scrivi il codice di riserva intero: 10 lettere e numeri." : "Scrivi tutte le 6 cifre del codice.");

/** Dopo la password: il codice. */
export function CodeStep({ ticket, onDone, onRestart }: { ticket: string; onDone: (s: Session) => void; onRestart: (message: string) => void }) {
  const screen = usePsyScreenStyles();
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    if (busy) return;
    if (!codeReady(code, recovery)) return setError(codeMissing(recovery));
    setBusy(true);
    setError("");
    try {
      onDone(await api<Session>("/admin/login/code", { method: "POST", body: { ticket, code } }));
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) return onRestart(e.message);
      setError(e.message);
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={screen.root} testID="admin-code-screen">
      <TopBar testID="admin-code-topbar" back={false} />
      <ShortPage contentStyle={screen.content}>
        <Text style={screen.kicker}>PANNELLO</Text>
        <Text {...h1} style={screen.title}>{recovery ? "Usa un codice di riserva" : "Scrivi il codice"}</Text>
        <Text style={screen.body}>
          {recovery
            ? "È uno di quelli che hai conservato quando hai collegato il telefono. Ognuno vale una volta sola."
            : "Apri l'app dei codici sul telefono e scrivi le 6 cifre di AscoltaMente."}
        </Text>
        <CodeField value={code} onChange={setCode} onSubmit={send} recovery={recovery} />
        <ErrorText testID="admin-code-error" message={error} />
      </ShortPage>
      <Footer plain>
        <PrimaryButton testID="admin-code-button" label="Entra" loading={busy} onPress={send} />
        <PrimaryButton
          testID="admin-code-switch"
          label={recovery ? "Ho il telefono: uso l'app" : "Non ho il telefono"}
          variant="link"
          onPress={() => {
            setRecovery(!recovery);
            setCode("");
            setError("");
          }}
        />
      </Footer>
    </View>
  );
}

/** Collega l'app dei codici: la prima volta e quando si cambia telefono. */
export function SetupStep({ ticket, onDone, onRestart }: { ticket: string; onDone: (s: Session, codes: string[]) => void; onRestart: (message: string) => void }) {
  const screen = usePsyScreenStyles();
  const styles = useStyles();
  const { colors } = useTheme();
  const wide = useWide();
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string[] } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/admin/2fa/setup", { method: "POST", body: { ticket } })
      .then(setSetup)
      .catch((e) => onRestart(e.message));
    // Una sola volta per ogni attivazione
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket]);

  async function send() {
    if (busy) return;
    if (!codeReady(code)) return setError(codeMissing());
    setBusy(true);
    setError("");
    try {
      const { recovery_codes, ...session } = await api<Session & { recovery_codes: string[] }>("/admin/2fa/enable", { method: "POST", body: { ticket, code } });
      onDone(session, recovery_codes);
    } catch (e: any) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 409)) return onRestart(e.message);
      setError(e.message);
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  if (!setup) {
    return (
      <View style={[screen.root, screen.center]}>
        <ActivityIndicator color={colors.brandPrimary} />
      </View>
    );
  }

  const qr = <QrCode rows={setup.qr} />;
  return (
    <View style={screen.root} testID="admin-setup-screen">
      <TopBar testID="admin-setup-topbar" back={false} />
      <ShortPage contentStyle={screen.content}>
        <Text style={screen.kicker}>PANNELLO</Text>
        <Text {...h1} style={screen.title}>Collega il tuo telefono</Text>
        <Text style={screen.body}>
          Da ora, oltre alla password, serve un codice che cambia ogni 30 secondi. Lo crea un&apos;app gratuita sul tuo telefono.
        </Text>

        <Text {...h2} style={styles.step}>1. Installa l&apos;app dei codici</Text>
        <Text style={styles.text}>
          Va bene{" "}
          <Text style={styles.link} accessibilityRole="link" onPress={() => Linking.openURL(PLAY_STORE)}>
            Google Authenticator
          </Text>
          . Se ne usi già una, salta questo passo.
        </Text>

        <Text {...h2} style={styles.step}>2. Aggiungi AscoltaMente</Text>
        {wide ? (
          <>
            <Text style={styles.text}>Nell&apos;app tocca +, poi &quot;Scansiona un codice QR&quot;, e inquadra questo:</Text>
            {qr}
          </>
        ) : (
          <>
            <PrimaryButton testID="admin-setup-open-app" label="Apri nell'app dei codici" variant="ghost" onPress={() => Linking.openURL(setup.uri).catch(() => setError("Non riesco ad aprire l'app dei codici: usa la chiave qui sotto."))} />
            <Text style={styles.text}>Se hai questa pagina su un altro schermo, inquadra il codice QR con l&apos;app:</Text>
            {qr}
          </>
        )}
        <Text style={styles.text}>Se non funziona, scegli &quot;Inserisci una chiave di configurazione&quot; e copia questa:</Text>
        <Text selectable style={styles.secret} testID="admin-setup-secret">{setup.secret.match(/.{4}/g)!.join(" ")}</Text>

        <Text {...h2} style={styles.step}>3. Scrivi il codice che vedi</Text>
        <CodeField value={code} onChange={setCode} onSubmit={send} />
        <ErrorText testID="admin-setup-error" message={error} />
      </ShortPage>
      <Footer plain>
        <PrimaryButton testID="admin-setup-button" label="Collega il telefono" loading={busy} onPress={send} />
      </Footer>
    </View>
  );
}

/** I codici di riserva: si vedono una volta sola. */
export function RecoveryCodesStep({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const screen = usePsyScreenStyles();
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={screen.root} testID="admin-recovery-screen">
      <TopBar testID="admin-recovery-topbar" back={false} />
      <ShortPage contentStyle={screen.content}>
        <Text style={screen.kicker}>PANNELLO</Text>
        <Text {...h1} style={screen.title}>Conserva questi codici</Text>
        <Text style={screen.body}>Se perdi il telefono, ti fanno entrare lo stesso. Ognuno vale una volta sola.</Text>
        <View style={styles.codes} testID="admin-recovery-codes">
          {codes.map((c) => (
            <Text key={c} selectable style={styles.code}>{c}</Text>
          ))}
        </View>
        <View style={styles.warn}>
          <Feather name="alert-circle" size={20} color={colors.onWarm} />
          <Text style={styles.warnText}>
            Scrivili su carta e tienili in un posto sicuro, non solo su questo telefono. Quando chiudi questa pagina non potrai rivederli.
          </Text>
        </View>
      </ShortPage>
      <Footer plain>
        <PrimaryButton testID="admin-recovery-done" label="Li ho conservati" onPress={onDone} />
      </Footer>
    </View>
  );
}

/** Sempre scuro su bianco, anche con il tema scuro: altrimenti molte fotocamere non lo leggono. */
function QrCode({ rows }: { rows: string[] }) {
  const quiet = 4;
  const size = rows.length + quiet * 2;
  const d = rows.flatMap((row, y) => [...row].map((c, x) => (c === "1" ? `M${x + quiet} ${y + quiet}h1v1h-1z` : ""))).join("");
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Codice QR da inquadrare con l'app dei codici" style={{ alignSelf: "center" }} testID="admin-setup-qr">
      <Svg width={208} height={208} viewBox={`0 0 ${size} ${size}`}>
        <Rect width={size} height={size} fill="#FFFFFF" />
        <Path d={d} fill="#000000" />
      </Svg>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  step: { fontFamily: fonts.display, fontSize: fontSize.xl, color: c.onSurface, marginTop: spacing.sm },
  text: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
  link: { color: c.brandPrimary, textDecorationLine: "underline" },
  secret: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 26, fontWeight: "600", letterSpacing: 1, color: c.onSurface },
  codeInput: { fontSize: 22, letterSpacing: 3 },
  codes: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
  code: { width: "50%", textAlign: "center", fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, fontWeight: "700", letterSpacing: 0.5, color: c.onSurface },
  warn: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.warm },
  warnText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.onSurface },
}));
