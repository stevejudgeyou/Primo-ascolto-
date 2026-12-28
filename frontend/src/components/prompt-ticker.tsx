import Feather from "@react-native-vector-icons/feather";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { PROMPT_EVERY_S, PROMPTS } from "@/src/story";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

// Spunti facoltativi: avanzano da soli con il tempo del racconto; la persona può anche sfogliarli.
export function PromptTicker({ elapsedS, testID }: { elapsedS: number; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [idx, setIdx] = useState(0);
  const lastAuto = useRef(0);

  useEffect(() => {
    const auto = Math.min(PROMPTS.length - 1, Math.floor(elapsedS / PROMPT_EVERY_S));
    if (auto > lastAuto.current) {
      lastAuto.current = auto;
      setIdx((cur) => Math.max(cur, auto));
    }
  }, [elapsedS]);

  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.head}>
        <Text style={styles.label}>
          Spunto facoltativo · {idx + 1} di {PROMPTS.length}
        </Text>
        <View style={styles.nav}>
          <Pressable
            testID={`${testID}-prev`} accessibilityRole="button"
            accessibilityLabel="Spunto precedente"
            disabled={idx === 0}
            onPress={() => setIdx((i) => Math.max(0, i - 1))}
            style={[styles.navBtn, idx === 0 && styles.disabled]}
          >
            <Feather name="chevron-left" size={20} color={colors.onSurface} />
          </Pressable>
          <Pressable
            testID={`${testID}-next`} accessibilityRole="button"
            accessibilityLabel="Spunto successivo"
            disabled={idx === PROMPTS.length - 1}
            onPress={() => setIdx((i) => Math.min(PROMPTS.length - 1, i + 1))}
            style={[styles.navBtn, idx === PROMPTS.length - 1 && styles.disabled]}
          >
            <Feather name="chevron-right" size={20} color={colors.onSurface} />
          </Pressable>
        </View>
      </View>
      <Animated.Text key={idx} entering={FadeIn.duration(400)} style={styles.prompt} testID={`${testID}-text`}>
        {PROMPTS[idx]}
      </Animated.Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.sm,
    minHeight: 132,
  },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, letterSpacing: 0.3 },
  nav: { flexDirection: "row", gap: spacing.xs },
  navBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.pill },
  disabled: { opacity: 0.3 },
  prompt: { fontFamily: fonts.displayItalic, fontSize: fontSize.xl, lineHeight: 28, color: c.onSurface },
}));
