// Rientrare da un altro telefono con il codice conservato.
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { h1 } from "@/src/a11y";
import { api, getPersonToken, setPersonToken } from "@/src/api";
import { ShortPage } from "@/src/components/desktop";
import { HeadScene } from "@/src/components/head-scene";
import { JOURNEY } from "@/src/components/tree";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function EnterCode() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const valid = code.replace(/[^a-z0-9]/gi, "").length >= 16;

  // Chi è già entrato su questo telefono non deve sostituire il suo profilo per sbaglio
  useEffect(() => {
    getPersonToken().then((t) => t && router.replace("/"));
  }, []);

  async function submit() {
    if (inFlight.current) return;
    if (!valid) return setError("Il codice non è completo: sono 16 lettere e numeri.");
    inFlight.current = true;
    setLoading(true);
    setError("");
    try {
      const res = await api<{ token: string }>("/persons/recover", { method: "POST", body: { code } });
      await setPersonToken(res.token);
      router.replace("/");
    } catch (e: any) {
      setError(e.message);
      inFlight.current = false;
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.root} testID="recover-screen">
      <TopBar testID="recover-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Text {...h1} style={styles.title}>Scrivi il tuo codice</Text>
        <Text style={styles.body}>È quello che hai conservato: 16 lettere e numeri. Dopo, il vecchio telefono non potrà più entrare.</Text>
        <TextInput
          testID="recover-input"
          aria-label="Il tuo codice"
          value={code}
          onChangeText={(t) => {
            setCode(t);
            setError("");
          }}
          placeholder="XXXX-XXXX-XXXX-XXXX"
          placeholderTextColor={colors.muted}
          maxLength={40}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="done"
          onSubmitEditing={submit}
          style={styles.input}
        />
        <ErrorText testID="recover-error" message={error} />
        <HeadScene growth={JOURNEY.welcome} testID="recover-tree" />
      </ShortPage>
      <KeyboardStickyView offset={{ opened: insets.bottom }}>
        <Footer ground emergencyID="recover-emergency-112">
          <PrimaryButton testID="recover-button" label="Entra" loading={loading} onPress={submit} />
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
    fontFamily: fonts.text,
    fontSize: fontSize.xl,
    letterSpacing: 1,
    color: c.onSurface,
  },
}));
