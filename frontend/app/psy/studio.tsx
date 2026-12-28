// Dati dello studio: lo psicologo li inserisce una volta sola e l'app li usa per compilare il consenso informato.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { ApiError, api, setPsyToken } from "@/src/api";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { Problems, Spot, useMissing } from "@/src/components/missing";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, useTheme } from "@/src/theme";

type Studio = {
  address: string;
  phone: string;
  pec: string;
  vat_number: string;
  services: string;
  tools: string;
  session_minutes: string;
  frequency: string;
  fee_note: string;
  payment_methods: string;
  online_platform: string;
  insurance_company: string;
  insurance_policy: string;
};

const FIELDS: { key: keyof Studio; label: string; hint?: string; required?: boolean; keyboard?: "numeric" | "phone-pad" | "email-address" }[] = [
  { key: "address", label: "Indirizzo dello studio", hint: "Via, numero, CAP e città", required: true },
  { key: "phone", label: "Telefono dello studio", required: true, keyboard: "phone-pad" },
  { key: "pec", label: "PEC (facoltativa)", keyboard: "email-address" },
  { key: "vat_number", label: "Partita IVA (facoltativa)", keyboard: "numeric" },
  { key: "services", label: "Prestazioni che offri", hint: "Es. consulenza e sostegno psicologico, psicoterapia", required: true },
  { key: "tools", label: "Strumenti principali", hint: "Es. colloquio clinico, test", required: true },
  { key: "session_minutes", label: "Durata di un incontro (minuti)", required: true, keyboard: "numeric" },
  { key: "frequency", label: "Frequenza indicativa", hint: "Es. settimanale", required: true },
  { key: "fee_note", label: "Note sul compenso (facoltative)", hint: "Es. esente IVA, comprensivo di ENPAP 2%" },
  { key: "payment_methods", label: "Modalità di pagamento", required: true },
  { key: "online_platform", label: "Piattaforma per gli incontri online (facoltativa)", hint: "Es. Google Meet" },
  { key: "insurance_company", label: "Compagnia dell'assicurazione professionale", required: true },
  { key: "insurance_policy", label: "Numero di polizza", required: true },
];

function fromApi(s: any): Studio {
  const out = {} as Studio;
  for (const f of FIELDS) out[f.key] = s?.[f.key] == null ? "" : String(s[f.key]);
  return out;
}

function PsyStudio() {
  const styles = useScreenStyles();
  const own = useStyles();
  const form = useFormStyles();
  const { colors } = useTheme();
  const [studio, setStudio] = useState<Studio | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api<{ studio: any }>("/psy/me/studio", { auth: "psy" })
      .then((r) => setStudio(fromApi(r.studio)))
      .catch(async (e) => {
        if (e instanceof ApiError && e.status === 401) {
          await setPsyToken(null);
          return router.replace("/psy/login");
        }
        setError(e.message);
      });
  }, []);

  const problems: Problems = [];
  for (const f of studio ? FIELDS : []) {
    if (f.required && !studio![f.key].trim()) problems.push([f.key, `Manca: ${f.label.replace(/ \(.*/, "").toLowerCase()}.`]);
    else if (f.key === "session_minutes" && !(Number(studio![f.key]) >= 15)) problems.push([f.key, "Scrivi i minuti: almeno 15."]);
  }
  const missing = useMissing(problems);

  async function save() {
    if (!studio || !missing.check()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body: Record<string, unknown> = { ...studio, session_minutes: Number(studio.session_minutes) };
      for (const k of ["pec", "vat_number", "fee_note", "online_platform"]) if (!body[k]) body[k] = null;
      const r = await api<{ studio: any }>("/psy/me/studio", { method: "PUT", auth: "psy", body });
      setStudio(fromApi(r.studio));
      setNotice("Dati salvati. Li useremo per compilare i prossimi consensi.");
      if (router.canGoBack()) router.back();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!studio) {
    return <LoadScreen testID="psy-studio" error={error} />;
  }

  return (
    <View style={styles.root} testID="psy-studio-screen">
      <TopBar testID="psy-studio-topbar" />
      <KeyboardAwareScrollView {...missing.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>AREA PSICOLOGI</Text>
        <Text {...h1} style={styles.title}>Dati per il consenso informato</Text>
        <Text style={styles.body}>
          Li inserisci una volta sola. L&apos;app li usa, insieme ai dati della persona, per compilare il consenso informato e
          l&apos;informativa privacy: la persona li legge e, se è d&apos;accordo, li firma.
        </Text>
        {FIELDS.map((f) => (
          <Spot key={f.key} missing={missing} id={f.key}>
            <Field label={f.label}>
              <TextInput
                testID={`psy-studio-${f.key}`}
                value={studio[f.key]}
                onChangeText={(v) => {
                  setStudio({ ...studio, [f.key]: v });
                  setNotice("");
                }}
                placeholder={f.hint}
                placeholderTextColor={colors.muted}
                keyboardType={f.keyboard ?? "default"}
                autoCapitalize={f.keyboard === "email-address" ? "none" : "sentences"}
                style={form.input}
              />
            </Field>
          </Spot>
        ))}
        <Text style={own.hint}>Compenso, nome e numero dell&apos;Albo vengono dal tuo profilo.</Text>
        {notice ? <Text style={own.notice}>{notice}</Text> : null}
        <ErrorText testID="psy-studio-error" message={error} />
      </KeyboardAwareScrollView>
      <Footer>
        <PrimaryButton testID="psy-studio-save-button" label="Salva i dati dello studio" loading={busy} onPress={save} />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  hint: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  notice: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
}));

export default retryable(PsyStudio);
