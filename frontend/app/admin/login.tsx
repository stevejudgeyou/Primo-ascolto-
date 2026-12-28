// Step 11: accesso al pannello. L'account si crea solo da riga di comando (backend/admin_psy.py crea-admin).
// Prima email e password, poi il codice del telefono; la prima volta il telefono si collega qui.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";

import { h1 } from "@/src/a11y";
import { api, getAdminSetup, getAdminToken, setAdminSetup, setAdminToken } from "@/src/api";
import { CodeStep, RecoveryCodesStep, SetupStep } from "@/src/components/admin-2fa";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useStyles } from "@/src/components/psy-screen-styles";
import { ShortPage } from "@/src/components/desktop";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";

export default function AdminLogin() {
  const styles = useStyles();
  const form = useFormStyles();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState<{ step: "code" | "setup"; ticket: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);

  useEffect(() => {
    getAdminToken().then(async (t) => {
      if (t) return router.replace("/admin");
      const ticket = await getAdminSetup();
      if (ticket) setStep({ step: "setup", ticket });
    });
  }, []);

  function restart(message: string) {
    setAdminSetup(null);
    setStep(null);
    setPassword("");
    setError(message);
  }

  async function login() {
    if (busy) return;
    if (!email.trim()) return setError("Scrivi la tua email.");
    if (!password) return setError("Scrivi la password.");
    setBusy(true);
    setError("");
    try {
      const d = await api<{ step: "code" | "setup"; ticket: string }>("/admin/login", { method: "POST", body: { email, password } });
      if (d.step === "setup") await setAdminSetup(d.ticket);
      setStep(d);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (codes) return <RecoveryCodesStep codes={codes} onDone={() => router.replace("/admin")} />;
  if (step?.step === "setup") {
    return (
      <SetupStep
        ticket={step.ticket}
        onRestart={restart}
        onDone={async (s, c) => {
          await setAdminToken(s.token);
          await setAdminSetup(null);
          setCodes(c);
        }}
      />
    );
  }
  if (step) {
    return (
      <CodeStep
        ticket={step.ticket}
        onRestart={restart}
        onDone={async (s) => {
          await setAdminToken(s.token);
          router.replace("/admin");
        }}
      />
    );
  }

  return (
    <View style={styles.root} testID="admin-login-screen">
      <TopBar testID="admin-login-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Text style={styles.kicker}>PANNELLO</Text>
        <Text {...h1} style={styles.title}>Accesso riservato</Text>
        <Field label="Email">
          <TextInput testID="admin-email-input" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={form.input} />
        </Field>
        <Field label="Password">
          <TextInput testID="admin-password-input" value={password} onChangeText={setPassword} secureTextEntry onSubmitEditing={login} style={form.input} />
        </Field>
        <ErrorText testID="admin-login-error" message={error} />
      </ShortPage>
      <Footer plain>
        <PrimaryButton testID="admin-login-button" label="Continua" loading={busy} onPress={login} />
      </Footer>
    </View>
  );
}
