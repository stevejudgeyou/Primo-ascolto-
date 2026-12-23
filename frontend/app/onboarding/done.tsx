import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { api, setPersonToken } from "@/src/api";
import { HeadScene } from "@/src/components/head-scene";
import { JOURNEY } from "@/src/components/tree";
import { ShortPage } from "@/src/components/desktop";
import { Footer, PrimaryButton, PROGRESS, TopBar } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Me = { alias: string; consent: { version: string; signed_at: string } | null };

export default function Done() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    api<Me>("/persons/me", { auth: true }).then(setMe).catch(() => router.replace("/"));
  }, []);

  const signed = me?.consent ? new Date(me.consent.signed_at) : null;

  return (
    <View style={styles.root} testID="done-screen">
      <TopBar back={false} progress={PROGRESS.consentSigned} testID="done-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Animated.View entering={FadeIn.duration(500)} style={{ gap: spacing.lg }}>
          <View style={styles.icon}>
            <Feather name="check" size={28} color={colors.onBrandTertiary} />
          </View>
          <Text style={styles.title} testID="done-greeting">
            Grazie{me ? `, ${me.alias}` : ""}.
          </Text>
          <Text style={styles.body}>Il consenso è firmato. Quando vuoi, puoi iniziare a raccontare.</Text>
          {signed ? (
            <View style={styles.card} testID="done-consent-summary">
              <Text style={styles.cardLabel}>Consenso firmato</Text>
              <Text style={styles.cardValue}>
                {signed.toLocaleDateString("it-IT")} alle {signed.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}
              </Text>
              <Text style={styles.cardLabel}>Versione del testo {me?.consent?.version}</Text>
            </View>
          ) : null}
        </Animated.View>
        <HeadScene growth={JOURNEY.storyStart} testID="done-tree" />
      </ShortPage>
      <Footer ground emergencyID="done-emergency-112">
        <PrimaryButton testID="done-start-story-button" label="Inizia a raccontare" onPress={() => router.push("/story")} />
        <PrimaryButton
          testID="done-reset-button"
          label="Ricomincia (solo per prova)"
          variant="ghost"
          onPress={async () => {
            await setPersonToken(null);
            router.replace("/");
          }}
        />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.lg },
  icon: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: c.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 38, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  card: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  cardLabel: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  cardValue: { fontFamily: fonts.text, fontSize: fontSize.lg, color: c.onSurface, fontWeight: "600" },
}));
