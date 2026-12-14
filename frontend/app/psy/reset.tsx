// Il link dell'email porta qui: si sceglie la nuova password (il link vale un'ora e una volta sola).
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { api, setPsyToken } from "@/src/api";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useStyles } from "@/src/components/psy-screen-styles";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";

const MIN = 10;

export default function PsyReset() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const styles = useStyles();
  const form = useFormStyles();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api("/psy/password/reset", { method: "POST", body: { token, new: pw } });
      await setPsyToken(null); // si rientra con la nuova password
      setDone(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const mismatch = pw2.length > 0 && pw !== pw2;
  return (
    <View style={styles.root} testID="psy-reset-screen">
      <TopBar testID="psy-reset-topbar" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>AREA PSICOLOGI</Text>
        <Text style={styles.title}>{done ? "Password cambiata" : "Scegli una nuova password"}</Text>
        {!token ? (
          <ErrorText testID="psy-reset-no-token" message="Il link non è completo. Aprilo di nuovo dall'email o chiedine uno nuovo." />
        ) : done ? (
          <Text style={styles.body} testID="psy-reset-done">
            Fatto. Per sicurezza abbiamo chiuso gli accessi aperti sugli altri dispositivi: entra con la nuova password.
          </Text>
        ) : (
          <>
            <Field label={`Nuova password (almeno ${MIN} caratteri)`}>
              <TextInput testID="psy-reset-password-input" value={pw} onChangeText={setPw} secureTextEntry autoComplete="new-password" style={form.input} />
            </Field>
            <Field label="Ripeti la password">
              <TextInput testID="psy-reset-password2-input" value={pw2} onChangeText={setPw2} secureTextEntry autoComplete="new-password" style={form.input} />
            </Field>
            {mismatch ? <ErrorText testID="psy-reset-mismatch" message="Le due password non coincidono." /> : null}
          </>
        )}
        <ErrorText testID="psy-reset-error" message={error} />
      </KeyboardAwareScrollView>
      <Footer>
        {done || !token ? (
          <PrimaryButton
            testID="psy-reset-login-button"
            label={done ? "Entra" : "Chiedi un nuovo link"}
            onPress={() => router.replace(done ? "/psy/login" : "/psy/forgot")}
          />
        ) : (
          <PrimaryButton
            testID="psy-reset-save-button"
            label="Salva la nuova password"
            disabled={pw.length < MIN || pw !== pw2}
            loading={busy}
            onPress={save}
          />
        )}
      </Footer>
    </View>
  );
}
