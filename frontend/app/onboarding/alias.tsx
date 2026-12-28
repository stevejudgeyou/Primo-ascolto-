import { h1 } from "@/src/a11y";
import { HeadScene } from "@/src/components/head-scene";
import { JOURNEY } from "@/src/components/tree";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, getPersonToken, setPersonToken } from "@/src/api";
import { ShortPage } from "@/src/components/desktop";
import { Spot, useMissing } from "@/src/components/missing";
import { ErrorText, Footer, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function Alias() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [alias, setAlias] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const missing = useMissing(alias.trim() ? [] : [["alias", "Scrivi un nome per continuare. Può essere inventato."]]);
  const { adult } = useLocalSearchParams<{ adult?: string }>();
  // Un ref blocca subito il secondo invio (Invio premuto due volte); lo stato arriva un attimo dopo
  const inFlight = useRef(false);

  // Chi ha già un profilo non deve crearne un altro: la schermata iniziale lo porta al passo giusto
  useEffect(() => {
    getPersonToken().then((t) => t && router.replace("/"));
  }, []);

  async function submit() {
    if (inFlight.current || !missing.check()) return;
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
      <TopBar progress={PROGRESS.alias} testID="alias-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Text {...h1} style={styles.title}>Come vuoi che ti chiamiamo?</Text>
        <Text style={styles.body}>Puoi usare un nome inventato. Lo vedrà solo lo psicologo che sceglierai.</Text>
        <Spot missing={missing} id="alias">
          <TextInput
            testID="alias-input"
            aria-label="Come vuoi che ti chiamiamo?"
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
        </Spot>
        <ErrorText testID="alias-error" message={error} />
        <HeadScene growth={JOURNEY.onboarding} testID="alias-tree" />
      </ShortPage>
      <KeyboardStickyView offset={{ opened: insets.bottom }}>
        <Footer ground emergencyID="alias-emergency-112">
          <PrimaryButton testID="alias-continue-button" label="Continua" loading={loading} onPress={submit} />
        </Footer>
      </KeyboardStickyView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.lg },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  input: {
    minHeight: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: spacing.lg,
    fontFamily: fonts.display,
    fontSize: fontSize.xl,
    color: c.onSurface,
  },
}));
