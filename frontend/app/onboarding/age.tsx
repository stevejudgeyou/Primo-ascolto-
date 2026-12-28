import Feather from "@react-native-vector-icons/feather";
import { h1 } from "@/src/a11y";
import { HeadScene } from "@/src/components/head-scene";
import { JOURNEY } from "@/src/components/tree";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { getPersonToken } from "@/src/api";

import { ShortPage } from "@/src/components/desktop";
import { Spot, useMissing } from "@/src/components/missing";
import { Footer, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function AgeGate() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [checked, setChecked] = useState(false);
  const missing = useMissing(checked ? [] : [["age", "Per continuare, tocca qui sopra per dichiarare che hai almeno 18 anni."]]);

  // A person already has a session: the welcome screen routes them to the right step
  useEffect(() => {
    getPersonToken().then((t) => t && router.replace("/"));
  }, []);

  return (
    <View style={styles.root} testID="age-screen">
      <TopBar progress={PROGRESS.age} testID="age-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Text {...h1} style={styles.title}>Hai almeno 18 anni?</Text>
        <Text style={styles.body}>
          Il servizio è riservato a persone maggiorenni. Se hai meno di 18 anni puoi parlare con un adulto di fiducia o chiamare il
          Telefono Azzurro al 19696.
        </Text>
        <Spot missing={missing} id="age">
          <Pressable
            testID="age-confirm-checkbox"
            accessibilityRole="checkbox"
            aria-checked={checked}
            onPress={() => setChecked((v) => !v)}
            style={[styles.check, checked && styles.checkOn]}
          >
            <View style={[styles.box, checked && styles.boxOn]}>
              {checked ? <Feather name="check" size={16} color={colors.onBrandPrimary} /> : null}
            </View>
            <Text style={styles.checkText}>Dichiaro di avere almeno 18 anni</Text>
          </Pressable>
        </Spot>
        <HeadScene growth={JOURNEY.onboarding} testID="age-tree" />
      </ShortPage>
      <Footer ground emergencyID="age-emergency-112">
        <PrimaryButton testID="age-continue-button" label="Continua" onPress={() => missing.check() && router.push({ pathname: "/onboarding/alias", params: { adult: "1" } })} />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.lg },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  check: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
    minHeight: 56,
  },
  checkOn: { borderColor: c.brandPrimary },
  box: {
    width: 24,
    height: 24,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: c.borderControl,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  checkText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.lg, color: c.onSurface },
}));
