// Scelte da toccare, una accanto all'altra (moduli dello psicologo, orari della settimana).
import Feather from "@react-native-vector-icons/feather";
import { Pressable, Text, View } from "react-native";

import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export function Chips({
  items,
  isOn,
  onPress,
  label,
  testID,
}: {
  items: { value: string; label: string }[];
  label?: string; // a cosa si riferiscono le scelte, per il lettore di schermo
  isOn: (v: string) => boolean;
  onPress: (v: string) => void;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.chips} testID={testID} role={label ? "group" : undefined} aria-label={label}>
      {items.map((it) => {
        const on = isOn(it.value);
        return (
          <Pressable
            key={it.value}
            testID={`${testID}-${it.value.replace(/[\s']+/g, "-")}`}
            accessibilityRole="checkbox"
            aria-checked={on}
            onPress={() => onPress(it.value)}
            style={[styles.chip, on && styles.chipOn]}
          >
            {on ? <Feather name="check" size={14} color={colors.onBrandPrimary} /> : null}
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceSecondary,
  },
  chipOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.onSurface },
  chipTextOn: { color: c.onBrandPrimary, fontWeight: "600" },
}));
