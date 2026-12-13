// Stili comuni alle schermate dell'area psicologi (Step 8).
import { fontSize, fonts, makeStyles, spacing } from "@/src/theme";

export const usePsyScreenStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  kicker: { fontFamily: fonts.text, fontSize: fontSize.sm, letterSpacing: 2, color: c.muted },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.onSurface },
  body: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 24, color: c.muted },
  link: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  linkText: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.brandPrimary, textDecorationLine: "underline" },
}));
