import { Platform, Switch } from "react-native";

import { useTheme } from "@/src/theme";

// Nel browser il pallino acceso ha un suo colore (un verde acqua che non è nostro), da indicare a parte
const web = (color: string) => (Platform.OS === "web" ? { activeThumbColor: color } : {});

/** L'interruttore con i nostri colori. */
export function Toggle({ label, value, onChange, disabled, testID }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; testID: string }) {
  const { colors } = useTheme();
  return (
    <Switch
      testID={testID}
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      trackColor={{ true: colors.brandPrimary, false: colors.borderControl }}
      thumbColor={colors.surfaceSecondary}
      {...web(colors.surfaceSecondary)}
    />
  );
}
