import { JOURNEY } from "@/src/components/tree";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, getPersonToken, setPersonToken } from "@/src/api";
import { ErrorText, PrimaryButton, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function Alias() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [alias, setAlias] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const valid = alias.trim().length > 0;
  const { adult } = useLocalSearchParams<{ adult?: string }>();
  // Un ref blocca subito il secondo invio (Invio premuto due volte); lo stato arriva un attimo dopo
  const inFlight = useRef(false);

  // Chi ha già un profilo non deve crearne un altro: la schermata iniziale lo porta al passo giusto
  useEffect(() => {
    getPersonToken().then((t) => t && router.replace("/"));
  }, []);

  async function submit() {
    if (!valid || inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError("");
    try {
      const res = await api<{ token: string }>("/persons", { method: "POST", body: { alias: alias.trim(), age_confirmed: true } });
      await setPersonToken(res.token);
      router.replace("/onboarding/consent");
    } catch (e: any) {
      setError(e.message);
      inFlight.current = false;
    } finally {
      setLoading(false);
    }
  }

  // Age must be confirmed on the previous screen; never assume it
  if (adult !== "1") return <Redirect href="/" />;

  return (
    <View style={styles.root} testID="alias-screen">
      <TopBar growth={JOURNEY.onboarding} testID="alias-topbar" step={2} total={3} />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.title}>Come vuoi che ti chiamiamo?</Text>
        <Text style={styles.body}>Puoi usare un nome inventato. Lo vedrà solo lo psicologo a cui verrà assegnata la tua richiesta.</Text>
        <TextInput
          testID="alias-input"
          value={alias}
          onChangeText={setAlias}
          placeholder="Ad esempio: Luna"
          placeholderTextColor={colors.muted}
          maxLength={40}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={submit}
          style={styles.input}
        />
        <ErrorText testID="alias-error" message={error} />
      </KeyboardAwareScrollView>
      <KeyboardStickyView offset={{ opened: insets.bottom }}>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
          <PrimaryButton testID="alias-continue-button" label="Continua" disabled={!valid} loading={loading} onPress={submit} />
        </View>
      </KeyboardStickyView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.lg },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  input: {
    minHeight: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: spacing.lg,
    fontFamily: fonts.display,
    fontSize: fontSize.xl,
    color: c.onSurface,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: c.surface,
    borderTopWidth: 1,
    borderTopColor: c.divider,
  },
}));
