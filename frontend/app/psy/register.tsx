// Step 8: registrazione dello psicologo. Il profilo resta "in verifica" finché non controlliamo l'Albo.
import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { api, setPsyToken } from "@/src/api";
import { Problems, Spot, useMissing } from "@/src/components/missing";
import {
  EMPTY_PROFILE,
  Field,
  PsyOptions,
  PsyProfile,
  PsyProfileForm,
  profileBody,
  profileProblems,
  useStyles as useFormStyles,
} from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function PsyRegister() {
  const styles = useScreenStyles();
  const form = useFormStyles();
  const own = useStyles();
  const { colors } = useTheme();
  const [options, setOptions] = useState<PsyOptions | null>(null);
  const [profile, setProfile] = useState<PsyProfile>(EMPTY_PROFILE);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<PsyOptions>("/psy/options").then(setOptions).catch((e) => setError(e.message));
  }, []);

  const minPw = options?.min_password ?? 10;
  const problems: Problems = [];
  if (!/\S+@\S+\.\S+/.test(email.trim())) problems.push(["email", "Scrivi un indirizzo email valido."]);
  if (password.length < minPw) problems.push(["password", `La password deve avere almeno ${minPw} caratteri.`]);
  problems.push(...profileProblems(profile));
  if (!privacy) problems.push(["privacy", "Per creare il profilo serve il tuo consenso."]);
  const missing = useMissing(problems);

  async function register() {
    if (!missing.check()) return;
    setBusy(true);
    setError("");
    try {
      const d = await api<{ token: string }>("/psy/register", {
        method: "POST",
        body: { ...profileBody(profile), email: email.trim(), password, privacy_accepted: privacy },
      });
      await setPsyToken(d.token);
      router.replace("/psy/profile");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!options) {
    return (
      <View style={[styles.root, styles.center]}>
        {error ? <ErrorText testID="psy-register-load-error" message={error} /> : <ActivityIndicator color={colors.brandPrimary} />}
      </View>
    );
  }

  return (
    <View style={styles.root} testID="psy-register-screen">
      <TopBar testID="psy-register-topbar" />
      <KeyboardAwareScrollView {...missing.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>AREA PSICOLOGI</Text>
        <Text {...h1} style={styles.title}>Crea il tuo profilo</Text>
        <Text style={styles.body}>
          Prima di proporti alle persone controlliamo la tua iscrizione all&apos;Albo. Per compilare il profilo bastano pochi minuti.
        </Text>

        <Spot missing={missing} id="email">
          <Field label="Email">
            <TextInput
              testID="psy-email-input"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              style={form.input}
            />
          </Field>
        </Spot>
        <Spot missing={missing} id="password">
          <Field label={`Password (almeno ${minPw} caratteri)`}>
            <TextInput
              testID="psy-password-input"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              style={form.input}
            />
          </Field>
        </Spot>
        <PsyProfileForm value={profile} onChange={setProfile} options={options} missing={missing} />

        <Spot missing={missing} id="privacy">
          <Pressable
            testID="psy-privacy-checkbox"
            accessibilityRole="checkbox"
            aria-checked={privacy}
            onPress={() => setPrivacy((v) => !v)}
            style={own.check}
          >
            <View style={[own.box, privacy && own.boxOn]}>
              {privacy ? <Feather name="check" size={16} color={colors.onBrandPrimary} /> : null}
            </View>
            <Text style={[form.small, { flex: 1, color: colors.onSurface }]}>
              Acconsento al trattamento dei miei dati professionali per verificare l&apos;iscrizione all&apos;Albo e per essere
              proposto alle persone che usano AscoltaMente.
            </Text>
          </Pressable>
        </Spot>
        <ErrorText testID="psy-register-error" message={error} />
      </KeyboardAwareScrollView>
      <Footer>
        <PrimaryButton testID="psy-register-button" label="Crea il profilo" loading={busy} onPress={register} />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  check: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", marginTop: spacing.lg },
  box: {
    width: 26,
    height: 26,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: c.borderStrong,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.surfaceSecondary,
  },
  boxOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
}));
