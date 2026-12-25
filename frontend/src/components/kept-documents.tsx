// Consensi firmati da persone che poi hanno cambiato psicologo o cancellato l'account: da scaricare entro 30 giorni.
import Feather from "@react-native-vector-icons/feather";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { h2 } from "@/src/a11y";
import { api } from "@/src/api";
import { formatDate, openPdf } from "@/src/components/clinical-consent";
import { ErrorText } from "@/src/components/ui";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type KeptDocument = {
  id: string;
  signer_name: string | null;
  signed_at: string;
  delete_at: string;
  downloaded_at: string | null;
};

export function KeptDocuments() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [docs, setDocs] = useState<KeptDocument[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useFocusEffect(
    useCallback(() => {
      api<{ documents: KeptDocument[] }>("/psy/documents", { auth: "psy" })
        .then((d) => {
          setDocs(d.documents);
          setError("");
        })
        .catch((e: any) => {
          if (e?.status !== 401) setError("Non riesco a controllare se hai documenti da scaricare. Riprova più tardi.");
        });
    }, []),
  );

  async function download(id: string) {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ path: string }>(`/psy/documents/${id}/pdf-link`, { method: "POST", auth: "psy" });
      await openPdf(r.path);
      setDocs((all) => all.map((d) => (d.id === id ? { ...d, downloaded_at: new Date().toISOString() } : d)));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!docs.length) return error ? <ErrorText testID="psy-documents-error" message={error} /> : null;
  return (
    <View style={styles.box} testID="psy-documents">
      <Text {...h2} style={styles.title}>Documenti da scaricare</Text>
      <Text style={styles.text}>
        Queste persone non sono più in contatto con te nell&apos;app. Scarica il consenso che hanno firmato: devi conservarlo tu, per 5 anni.
      </Text>
      {docs.map((d, i) => (
        <View key={d.id} style={styles.row} testID={`psy-document-${i}`}>
          <Text style={styles.name}>{d.signer_name ?? "Consenso informato"}</Text>
          <Text style={styles.text}>
            Firmato il {formatDate(d.signed_at)}. {d.downloaded_at ? "Già aperto. " : ""}Si cancella il {formatDate(d.delete_at)}.
          </Text>
          <Pressable
            testID={`psy-document-${i}-download`}
            disabled={busy}
            onPress={() => download(d.id)}
            style={styles.link}
            accessibilityRole="button"
            accessibilityLabel={`Scarica il consenso firmato da ${d.signer_name ?? "questa persona"}`}
          >
            <Feather name="download" size={18} color={colors.brandPrimary} />
            <Text style={styles.linkText}>{d.downloaded_at ? "Scarica di nuovo" : "Scarica il PDF"}</Text>
          </Pressable>
        </View>
      ))}
      <ErrorText testID="psy-documents-error" message={error} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceTertiary },
  title: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  text: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  row: { gap: 4, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: c.border },
  name: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onSurface },
  link: { flexDirection: "row", alignItems: "center", gap: spacing.xs, minHeight: 44, alignSelf: "flex-start" },
  linkText: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
}));
