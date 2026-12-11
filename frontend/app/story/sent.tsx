import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, setPersonToken } from "@/src/api";
import { EmergencyNote, Footer, PrimaryButton } from "@/src/components/ui";
import { fmt, StorySession } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function StorySent() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [s, setS] = useState<StorySession | null>(null);

  useEffect(() => {
    api<StorySession>("/sessions/current", { auth: true }).then(setS).catch(() => router.replace("/"));
  }, []);

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing["2xl"] }]} testID="story-sent-screen">
      <Animated.View entering={FadeIn.duration(500)} style={styles.content}>
        <View style={styles.icon}>
          <Feather name="check" size={28} color={colors.onBrandTertiary} />
        </View>
        <Text style={styles.title}>Il tuo racconto è stato salvato.</Text>
        {s ? (
          <View style={styles.card} testID="story-sent-summary">
            <Text style={styles.cardLabel}>{s.mode === "audio" ? "Registrazione audio cifrata" : "Racconto scritto"}</Text>
            <Text style={styles.cardValue}>
              {s.mode === "audio" && s.audio ? `Durata ${fmt(s.audio.duration_s)}` : `${s.text_parts.length} ${s.text_parts.length === 1 ? "parte" : "parti"}`}
            </Text>
          </View>
        ) : null}
        <Text style={styles.body}>Nel prossimo passo il racconto verrà trascritto e potrai rileggerlo, correggerlo o togliere delle parti.</Text>
        <EmergencyNote testID="story-sent-emergency-112" />
      </Animated.View>
      <Footer>
        <PrimaryButton testID="story-sent-next-button" label="Trascrizione: prossimo passo" disabled onPress={() => {}} />
        <PrimaryButton
          testID="story-sent-reset-button"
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
  content: { flex: 1, paddingHorizontal: spacing.xl, gap: spacing.lg },
  icon: { width: 56, height: 56, borderRadius: radius.pill, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, padding: spacing.lg, gap: spacing.xs },
  cardLabel: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  cardValue: { fontFamily: fonts.text, fontSize: fontSize.lg, color: c.onSurface, fontWeight: "600" },
}));
