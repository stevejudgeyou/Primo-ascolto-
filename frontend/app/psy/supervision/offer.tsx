// Step 13: "Offro supervisione". Il profilo da supervisore, separato da quello per le persone.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1 } from "@/src/a11y";
import { api } from "@/src/api";
import { Chips } from "@/src/components/chips";
import { Field, useStyles as useFormStyles } from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { Toggle } from "@/src/components/toggle";
import { Problems, Spot, useMissing } from "@/src/components/missing";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { Offer, SupMode, handlePsyError } from "@/src/supervision";
import { fontSize, fonts, makeStyles, spacing } from "@/src/theme";

const EMPTY: Offer = { active: true, approach: "", themes: [], modes: [], city: null, fee_eur: 60, bio: "" };
const MODES: SupMode[] = ["online", "di persona"];

function SupervisionOffer() {
  const styles = useScreenStyles();
  const form = useFormStyles();
  const own = useStyles();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [themes, setThemes] = useState<string[]>([]);
  const [fee, setFee] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      api<{ offer: Offer | null; platform_fee_eur: number }>("/psy/me/supervision", { auth: "psy" }),
      api<{ themes: string[] }>("/psy/options"),
    ])
      .then(([o, opt]) => {
        setOffer(o.offer ? { ...EMPTY, ...o.offer } : EMPTY);
        setFee(o.platform_fee_eur);
        setThemes(opt.themes);
      })
      .catch((e) => handlePsyError(e, setError));
  }, []);

  const problems: Problems = [];
  if (offer?.active) {
    if (!offer.approach.trim()) problems.push(["approach", "Scrivi il tuo approccio."]);
    if (!offer.themes.length) problems.push(["themes", "Scegli almeno un tema."]);
    if (!offer.modes.length) problems.push(["modes", "Scegli online, di persona o tutti e due."]);
    if (offer.modes.includes("di persona") && !offer.city?.trim()) problems.push(["city", "Scrivi la città."]);
  }
  const missing = useMissing(problems);

  async function save() {
    if (!offer || !missing.check()) return;
    setBusy(true);
    setError("");
    try {
      await api("/psy/me/supervision", { method: "PUT", auth: "psy", body: offer });
      if (router.canGoBack()) router.back();
      else router.replace("/psy/supervision");
    } catch (e) {
      handlePsyError(e, setError);
    } finally {
      setBusy(false);
    }
  }

  if (!offer) {
    return <LoadScreen testID="sup-offer" error={error} />;
  }

  const set = (p: Partial<Offer>) => setOffer({ ...offer, ...p });
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <View style={styles.root} testID="sup-offer-screen">
      <TopBar testID="sup-offer-topbar" />
      <KeyboardAwareScrollView {...missing.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>SUPERVISIONE</Text>
        <Text {...h1} style={styles.title}>Offro supervisione</Text>
        <View style={own.switchRow}>
          <Text style={[own.strong, { flex: 1 }]}>Mostrami ai colleghi come supervisore</Text>
          <Toggle testID="sup-offer-active-switch" label="Mostrami ai colleghi come supervisore" value={offer.active} onChange={(v) => set({ active: v })} />
        </View>
        <Spot missing={missing} id="approach">
          <Field label="Il tuo approccio (es. cognitivo-comportamentale, sistemico)">
            <TextInput testID="sup-offer-approach-input" value={offer.approach} onChangeText={(v) => set({ approach: v })} maxLength={120} style={form.input} />
          </Field>
        </Spot>
        <Spot missing={missing} id="themes">
          <Field label="Su quali temi offri supervisione">
            <Chips
              items={themes.map((t) => ({ value: t, label: t }))}
              isOn={(v) => offer.themes.includes(v)}
              onPress={(v) => set({ themes: toggle(offer.themes, v) })}
              testID="sup-offer-themes"
            />
          </Field>
        </Spot>
        <Spot missing={missing} id="modes">
          <Field label="Come">
            <Chips
              items={MODES.map((m) => ({ value: m, label: m === "online" ? "Online" : "Di persona" }))}
              isOn={(v) => offer.modes.includes(v as SupMode)}
              onPress={(v) => set({ modes: toggle(offer.modes, v as SupMode) })}
              testID="sup-offer-modes"
            />
          </Field>
        </Spot>
        {offer.modes.includes("di persona") ? (
          <Spot missing={missing} id="city">
            <Field label="Città">
              <TextInput testID="sup-offer-city-input" value={offer.city ?? ""} onChangeText={(v) => set({ city: v })} maxLength={60} style={form.input} />
            </Field>
          </Spot>
        ) : null}
        <Field label="La tua tariffa per una supervisione (€)">
          <TextInput
            testID="sup-offer-fee-input"
            value={String(offer.fee_eur)}
            onChangeText={(v) => set({ fee_eur: Math.min(1000, Number(v.replace(/\D/g, "")) || 0) })}
            keyboardType="number-pad"
            maxLength={4}
            style={form.input}
          />
        </Field>
        <Field label="Due righe su di te (facoltativo)">
          <TextInput
            testID="sup-offer-bio-input"
            value={offer.bio}
            onChangeText={(v) => set({ bio: v })}
            multiline
            maxLength={600}
            style={[form.input, { minHeight: 96, textAlignVertical: "top" }]}
          />
        </Field>
        <Text style={own.hint}>
          Chi ti chiede una supervisione paga la tua tariffa più la quota del servizio di {fee} €. I pagamenti in app arriveranno presto.
        </Text>
        <ErrorText testID="sup-offer-error" message={error} />
      </KeyboardAwareScrollView>
      <Footer>
        <PrimaryButton testID="sup-offer-save-button" label="Salva" loading={busy} onPress={save} />
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  strong: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  hint: { fontFamily: fonts.text, fontSize: fontSize.sm, lineHeight: 20, color: c.muted },
}));

export default retryable(SupervisionOffer);
