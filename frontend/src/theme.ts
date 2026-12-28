// Design tokens for this app. Light theme only. Values from docs/design_guidelines.json.
// Build sheets with makeStyles; read useTheme().colors for non-style color props.

import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from "react-native";

export type ColorScheme = "light" | "dark";

const light = {
  surface: "#F9F8F6",
  onSurface: "#1E2320",
  surfaceSecondary: "#FFFFFF",
  onSurfaceSecondary: "#1E2320",
  surfaceTertiary: "#F0EFEB",
  onSurfaceTertiary: "#1E2320",
  surfaceInverse: "#1E2320",
  onSurfaceInverse: "#F9F8F6",
  muted: "#5D635F", // contrasto di almeno 4,8 anche sui riquadri verdi e caldi

  brand: "#4A5D4E",
  onBrand: "#FFFFFF",
  brandPrimary: "#4A5D4E",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#6B7A64",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#E3E7E1",
  onBrandTertiary: "#2A362D",

  // Colore caldo del tronco dell'albero: per ciò che è della persona o chiede attenzione con calma
  warm: "#F6EBE1",
  warmStrong: "#F1E2D6",
  onWarm: "#7A5442",

  success: "#507A57",
  onSuccess: "#FFFFFF",
  warning: "#A67C6B",
  onWarning: "#FFFFFF",
  error: "#C44D4D",
  errorStrong: "#A63434", // rosso leggibile anche in piccolo e sul prato verde
  onError: "#FFFFFF",
  info: "#6B8E9B",
  onInfo: "#FFFFFF",

  border: "#E8E6E1",
  borderStrong: "#D1CFC9",
  // Bordo di ciò che si tocca o si compila (campi, caselle, scelte): contrasto di almeno 3 su tutti gli sfondi chiari
  borderControl: "#868A82",
  divider: "#E8E6E1",
};

// Verde del prato da cui sale la testa (scelto da Stefano il 18/12).
export const GROUND = "#D3E0CC";

export type ThemeColors = typeof light;

export const fonts = {
  display: "Lora",
  displayItalic: "Lora-Italic",
  text: "DMSans",
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 32, "3xl": 48 };
export const radius = { sm: 6, md: 12, lg: 20, pill: 999 };
// Mai sotto 14: chi legge può essere stanco, agitato o vederci poco
export const fontSize = { sm: 14, base: 14, lg: 16, xl: 20, "2xl": 24, "3xl": 30 };

export const defaultScheme = "light" satisfies ColorScheme;

export const themes: { light: ThemeColors; dark?: ThemeColors } = { light };

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}

setColorScheme?.(themes.dark ? null : defaultScheme);

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const scheme: ColorScheme = (system === "light" || system === "dark") && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? themes.light };
}

type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

export function makeStyles<T extends NamedStyles<T>>(factory: (colors: ThemeColors) => T): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}
