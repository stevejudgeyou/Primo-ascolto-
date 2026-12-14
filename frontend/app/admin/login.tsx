// Step 11: accesso al pannello. L'account si crea solo da riga di comando (backend/admin_psy.py crea-admin).
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { api, getAdminToken, setAdminToken } from "@/src/api";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useStyles } from "@/src/components/psy-screen-styles";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";

export default function AdminLogin() {
  const styles = useStyles();
  const form = useFormStyles();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getAdminToken().then((t) => {
      if (t) router.replace("/admin");
    });
  }, []);

  async function login() {
    setBusy(true);
    setError("");
    try {
      const d = await api<{ token: string }>("/admin/login", { method: "POST", body: { email, password } });
      await setAdminToken(d.token);
      router.replace("/admin");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root} testID="admin-login-screen">
      <TopBar testID="admin-login-topbar" />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>PANNELLO</Text>
        <Text style={styles.title}>Accesso riservato</Text>
        <Field label="Email">
          <TextInput testID="admin-email-input" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={form.input} />
        </Field>
        <Field label="Password">
          <TextInput testID="admin-password-input" value={password} onChangeText={setPassword} secureTextEntry onSubmitEditing={login} style={form.input} />
        </Field>
        <ErrorText testID="admin-login-error" message={error} />
      </KeyboardAwareScrollView>
      <Footer>
        <PrimaryButton testID="admin-login-button" label="Entra" disabled={!email.trim() || !password} loading={busy} onPress={login} />
      </Footer>
    </View>
  );
}
