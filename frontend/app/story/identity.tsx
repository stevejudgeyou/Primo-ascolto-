// Step 10: "I miei dati". Servono allo psicologo per prenderti in carico e per la fattura.
// Restano cifrati e li vede solo lo psicologo che hai scelto, dopo che ha accettato e solo se li condividi.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { Spot, useMissing } from "@/src/components/missing";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { usePanelTree } from "@/src/components/desktop";
import { JOURNEY } from "@/src/components/tree";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { spacing, useTheme } from "@/src/theme";

type Identity = {
  first_name: string;
  last_name: string;
  tax_code: string;
  street: string;
  postal_code: string;
  city: string;
  province: string;
  email: string;
  phone: string;
};
const EMPTY: Identity = { first_name: "", last_name: "", tax_code: "", street: "", postal_code: "", city: "", province: "", email: "", phone: "" };
const FIELDS: { key: keyof Identity; label: string; props?: object }[] = [
  { key: "first_name", label: "Nome", props: { autoComplete: "given-name", autoCapitalize: "words" } },
  { key: "last_name", label: "Cognome", props: { autoComplete: "family-name", autoCapitalize: "words" } },
  { key: "tax_code", label: "Codice fiscale", props: { autoCapitalize: "characters", maxLength: 16 } },
  { key: "street", label: "Indirizzo di residenza (via e numero)", props: { autoComplete: "street-address" } },
  { key: "postal_code", label: "CAP", props: { keyboardType: "number-pad", maxLength: 5 } },
  { key: "city", label: "Comune", props: { autoCapitalize: "words" } },
  { key: "province", label: "Provincia (es. BO)", props: { autoCapitalize: "characters", maxLength: 2 } },
  { key: "email", label: "Email", props: { keyboardType: "email-address", autoCapitalize: "none", autoComplete: "email" } },
  { key: "phone", label: "Telefono", props: { keyboardType: "phone-pad", autoComplete: "tel" } },
];

export default function IdentityScreen() {
  usePanelTree(JOURNEY.accepted, true);
  const styles = useScreenStyles();
  const form = useFormStyles();
  const { colors } = useTheme();
  const [data, setData] = useState<Identity | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const missing = useMissing(
    FIELDS.filter((f) => data && !data[f.key].trim()).map((f): [string, string] => [f.key, `Manca: ${f.label.replace(/ \(.*/, "").toLowerCase().replace("cap", "CAP")}.`]),
  );

  useEffect(() => {
    api<{ identity: Identity | null }>("/persons/me/identity", { auth: true })
      .then((d) => setData(d.identity ?? EMPTY))
      .catch((e) => setError(e.message));
  }, []);

  async function save() {
    if (!data || !missing.check()) return;
    setBusy(true);
    setError("");
    try {
      await api("/persons/me/identity", { method: "PUT", auth: true, body: data });
      if (router.canGoBack()) router.back();
      else router.replace("/story/chat");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="identity-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  return (
    <View style={styles.root} testID="identity-screen">
      <TopBar testID="identity-topbar" />
      <KeyboardAwareScrollView {...missing.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text {...h1} style={styles.title}>I miei dati</Text>
        <Text style={styles.body}>
          Servono allo psicologo per prenderti in carico e per la fattura. Li salviamo cifrati e li vede solo lo psicologo che hai
          scelto, quando glieli condividi.
        </Text>
        <View style={{ gap: spacing.md }}>
          {FIELDS.map((f) => (
            <Spot key={f.key} missing={missing} id={f.key}>
              <Field label={f.label}>
                <TextInput
                  testID={`identity-${f.key}-input`}
                  value={data[f.key]}
                  onChangeText={(v) => setData({ ...data, [f.key]: v })}
                  style={form.input}
                  {...f.props}
                />
              </Field>
            </Spot>
          ))}
        </View>
        <ErrorText testID="identity-error" message={error} />
      </KeyboardAwareScrollView>
      <Footer emergencyID="identity-emergency-112">
        <PrimaryButton testID="identity-save-button" label="Salva i miei dati" loading={busy} onPress={save} />
      </Footer>
    </View>
  );
}
