// Step 13: richiesta di supervisione a un collega. Mai dati che rendono riconoscibile il paziente.
import Feather from "@react-native-vector-icons/feather";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { Chips } from "@/src/components/chips";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { Problems, Spot, useMissing } from "@/src/components/missing";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { SupMode, SupRequest, Supervisor, handlePsyError, modesLabel } from "@/src/supervision";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

function AskSupervision() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useScreenStyles();
  const form = useFormStyles();
  const own = useStyles();
  const { colors } = useTheme();
  const [sup, setSup] = useState<Supervisor | null>(null);
  const [fee, setFee] = useState(20);
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<SupMode | null>(null);
  const [noData, setNoData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ supervisors: Supervisor[]; platform_fee_eur: number }>("/psy/supervisors", { auth: "psy" })
      .then((d) => {
        const s = d.supervisors.find((x) => x.id === id);
        if (!s) return setError("Questo profilo non offre più supervisione.");
        setSup(s);
        setFee(d.platform_fee_eur);
        if (s.modes.length === 1) setMode(s.modes[0]);
      })
      .catch((e) => handlePsyError(e, setError));
  }, [id]);

  const problems: Problems = [];
  if (!reason.trim()) problems.push(["reason", "Scrivi su cosa vorresti confrontarti."]);
  if (!mode) problems.push(["mode", "Scegli online o di persona."]);
  if (!noData) problems.push(["nodata", "Conferma che non ci sono dati del paziente."]);
  const missing = useMissing(problems);

  async function send() {
    if (!missing.check()) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<SupRequest>("/psy/supervision/requests", {
        method: "POST",
        auth: "psy",
        body: { supervisor_id: id, reason, mode, no_patient_data: noData },
      });
      router.replace({ pathname: "/psy/supervision/[id]", params: { id: r.id } });
    } catch (e) {
      handlePsyError(e, setError);
    } finally {
      setBusy(false);
    }
  }

  if (!sup) {
    return <LoadScreen testID="sup-ask" error={error} />;
  }

  return (
    <View style={styles.root} testID="sup-ask-screen">
      <TopBar testID="sup-ask-topbar" />
      <KeyboardAwareScrollView {...missing.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>RICHIESTA DI SUPERVISIONE</Text>
        <Text {...h1} style={styles.title}>{sup.name}</Text>
        <View style={own.card}>
          <Text style={own.strong}>{sup.approach}</Text>
          <Text style={own.meta}>{sup.themes.join(", ")}</Text>
          <Text style={own.meta}>{modesLabel(sup.modes, sup.city)}</Text>
          {sup.bio ? <Text style={own.meta}>{sup.bio}</Text> : null}
          <Text style={own.meta}>Iscrizione verificata · Ordine {sup.albo_region}</Text>
        </View>
        <Spot missing={missing} id="reason">
          <Field label="Su cosa vorresti confrontarti">
            <TextInput
              testID="sup-ask-reason-input"
              value={reason}
              onChangeText={(v) => {
                setReason(v);
                setError("");
              }}
              multiline
              maxLength={2000}
              placeholder="Descrivi il caso in modo generale: età approssimativa, tema, cosa ti mette in difficoltà."
              placeholderTextColor={colors.muted}
              style={[form.input, { minHeight: 140, textAlignVertical: "top" }]}
            />
          </Field>
        </Spot>
        {sup.modes.length > 1 ? (
          <Spot missing={missing} id="mode">
            <Field label="Come">
              <Chips
                items={sup.modes.map((m) => ({ value: m, label: m === "online" ? "Online" : `Di persona a ${sup.city}` }))}
                isOn={(v) => mode === v}
                onPress={(v) => setMode(v as SupMode)}
                testID="sup-ask-mode"
              />
            </Field>
          </Spot>
        ) : null}
        <Spot missing={missing} id="nodata">
          <Pressable
            testID="sup-ask-nodata-checkbox"
            accessibilityRole="checkbox"
            aria-checked={noData}
            onPress={() => setNoData((v) => !v)}
            style={own.check}
          >
            <View style={[own.box, noData && own.boxOn]}>{noData ? <Feather name="check" size={16} color={colors.onBrandPrimary} /> : null}</View>
            <Text style={[own.meta, { flex: 1, color: colors.onSurface }]}>
              Non ho inserito nome, cognome, codice fiscale, contatti o altri dati che rendono riconoscibile il paziente.
            </Text>
          </Pressable>
        </Spot>
        <View style={own.price} testID="sup-ask-price">
          <Text style={own.meta}>
            Tariffa di {sup.name}: <Text style={own.strong}>{sup.fee_eur} €</Text>
          </Text>
          <Text style={own.meta}>
            Quota del servizio: <Text style={own.strong}>{fee} €</Text> (IVA inclusa)
          </Text>
          <Text style={own.hint}>Per ora non paghi nulla in app: i pagamenti arriveranno presto. Il collega ha 48 ore per rispondere.</Text>
        </View>
        <ErrorText testID="sup-ask-error" message={error} />
      </KeyboardAwareScrollView>
      <Footer>
        <PrimaryButton
          testID="sup-ask-send-button"
          label="Invia la richiesta"
          loading={busy}
          onPress={send}
        />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { padding: spacing.lg, gap: 4, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.borderStrong },
  strong: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "700", color: c.onSurface },
  meta: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  hint: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 20, color: c.muted },
  check: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: c.borderControl, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  price: { padding: spacing.lg, gap: 4, borderRadius: radius.md, backgroundColor: c.surfaceTertiary },
}));

export default retryable(AskSupervision);
