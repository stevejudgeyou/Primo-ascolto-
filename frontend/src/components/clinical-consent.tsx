// Consenso informato dello psicologo compilato dall'app: tipi e pezzi comuni a persona e psicologo.
import { Linking, Platform, Text, View } from "react-native";

import { API_BASE } from "@/src/api";
import { fontSize, fonts, makeStyles, radius, spacing } from "@/src/theme";

export type ClinicalConsentStatus = "none" | "to_sign" | "signed" | "discussed";

export type ClinicalConsent = {
  status: ClinicalConsentStatus;
  text?: string;
  signer_name?: string; // il nome da scrivere per firmare senza disegnare
  text_sha256?: string;
  version?: string;
  prepared_at?: string;
  signed_at?: string | null;
  sts_opposition?: boolean | null;
  discussed_at?: string | null;
  // solo per lo psicologo
  studio_complete?: boolean;
  identity_shared?: boolean;
};

export function formatDate(iso?: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
}

// Il PDF si apre con un link che vale pochi minuti (così funziona anche nel browser del telefono)
export async function openPdf(path: string) {
  const url = `${API_BASE}${path}`;
  if (Platform.OS === "web") window.open(url, "_blank");
  else await Linking.openURL(url);
}

// Stesso formato del consenso iniziale: paragrafi separati da una riga vuota, il primo è il titolo
export function ConsentParagraphs({ text, testID }: { text: string; testID: string }) {
  const styles = useStyles();
  const [, ...paragraphs] = text.split("\n\n");
  return (
    <View style={styles.card} testID={testID}>
      {paragraphs.map((p, i) => {
        const [head, ...rest] = p.split("\n");
        return rest.length ? (
          <View key={i} style={{ gap: spacing.xs }}>
            <Text style={styles.head}>{head}</Text>
            <Text style={styles.para}>{rest.join("\n")}</Text>
          </View>
        ) : (
          <Text key={i} style={styles.lead}>
            {p}
          </Text>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  head: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onSurface },
  para: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 21, color: c.onSurface },
  lead: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 21, color: c.muted },
}));
