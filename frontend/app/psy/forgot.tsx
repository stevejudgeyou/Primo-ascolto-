// "Password dimenticata?": chiede l'email e manda un link valido un'ora (Brevo).
import Feather from "@react-native-vector-icons/feather";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";

import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useStyles } from "@/src/components/psy-screen-styles";
import { ShortPage } from "@/src/components/desktop";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fontSize, fonts, radius, spacing, useTheme } from "@/src/theme";

export default function PsyForgot() {
  const styles = useStyles();
  const form = useFormStyles();
  const { colors } = useTheme();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    if (busy) return;
    if (!email.includes("@")) return setError("Scrivi un indirizzo email valido.");
    setBusy(true);
    setError("");
    try {
      const d = await api<{ message: string }>("/psy/password/forgot", { method: "POST", body: { email } });
      setSent(d.message);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root} testID="psy-forgot-screen">
      <TopBar testID="psy-forgot-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Text style={styles.kicker}>AREA PSICOLOGI</Text>
        <Text {...h1} style={styles.title}>Password dimenticata</Text>
        {sent ? (
          <View
            testID="psy-forgot-sent"
            style={{ flexDirection: "row", gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.brandTertiary }}
          >
            <Feather name="mail" size={22} color={colors.onBrandTertiary} />
            <Text style={{ flex: 1, fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 22, color: colors.onSurface }}>
              {sent} Il link vale un&apos;ora. Se non lo trovi, guarda anche nella posta indesiderata.
            </Text>
          </View>
        ) : (
          <>
            <Text style={styles.body}>Scrivi l&apos;email con cui hai creato l&apos;account: ti mandiamo un link per scegliere una nuova password.</Text>
            <Field label="Email">
              <TextInput
                testID="psy-forgot-email-input"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                onSubmitEditing={send}
                style={form.input}
              />
            </Field>
          </>
        )}
        <ErrorText testID="psy-forgot-error" message={error} />
      </ShortPage>
      {sent ? null : (
        <Footer plain>
          <PrimaryButton testID="psy-forgot-send-button" label="Mandami il link" loading={busy} onPress={send} />
        </Footer>
      )}
    </View>
  );
}
