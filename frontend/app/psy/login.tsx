// Step 8: accesso dello psicologo con email e password.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { h1 } from "@/src/a11y";
import { api, getPsyToken, setPsyToken } from "@/src/api";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useStyles } from "@/src/components/psy-screen-styles";
import { ShortPage } from "@/src/components/desktop";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { useTheme } from "@/src/theme";

export default function PsyLogin() {
  const styles = useStyles();
  const form = useFormStyles();
  const { colors } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getPsyToken().then((t) => {
      if (t) router.replace("/psy/requests");
    });
  }, []);

  async function login() {
    if (busy) return;
    if (!email.trim()) return setError("Scrivi la tua email.");
    if (!password) return setError("Scrivi la password.");
    setBusy(true);
    setError("");
    try {
      const d = await api<{ token: string }>("/psy/login", { method: "POST", body: { email, password } });
      await setPsyToken(d.token);
      router.replace("/psy/requests");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root} testID="psy-login-screen">
      <TopBar testID="psy-login-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Text style={styles.kicker}>AREA PSICOLOGI</Text>
        <Text {...h1} style={styles.title}>Entra nel tuo profilo</Text>
        <Field label="Email">
          <TextInput
            testID="psy-login-email-input"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholderTextColor={colors.muted}
            style={form.input}
          />
        </Field>
        <Field label="Password">
          <TextInput
            testID="psy-login-password-input"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            onSubmitEditing={login}
            style={form.input}
          />
        </Field>
        <ErrorText testID="psy-login-error" message={error} />
        <Pressable testID="psy-login-forgot-link" accessibilityRole="link" onPress={() => router.push("/psy/forgot")} style={styles.link}>
          <Text style={styles.linkText}>Password dimenticata?</Text>
        </Pressable>
        <Pressable testID="psy-login-register-link" accessibilityRole="link" onPress={() => router.push("/psy/register")} style={styles.link}>
          <Text style={styles.linkText}>Non hai un account? Registrati</Text>
        </Pressable>
      </ShortPage>
      <Footer plain>
        <PrimaryButton testID="psy-login-button" label="Entra" loading={busy} onPress={login} />
      </Footer>
    </View>
  );
}
