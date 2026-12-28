// La firma dei consensi: disegnata nel riquadro oppure, per chi non può o non riesce a disegnare
// (tastiera, lettore di schermo, difficoltà nei movimenti), scrivendo il proprio nome.
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { SignatureValue, useSignaturePad } from "@/src/components/signature-pad";
import { fontSize, fonts, makeStyles, radius, spacing } from "@/src/theme";

export const NO_SIGNATURE: SignatureValue = { paths: [], width: 0, height: 0 };

export function isSigned(s: SignatureValue) {
  return s.paths.length > 0 || !!s.typed_name?.trim();
}

/** `signer`: il nome da scrivere per firmare. Se manca, si può solo disegnare. */
export function SignatureField({
  value,
  onChange,
  onDrawingChange,
  signer,
  testID,
}: {
  value: SignatureValue;
  onChange: (v: SignatureValue) => void;
  onDrawingChange: (drawing: boolean) => void;
  signer?: string;
  testID: string;
}) {
  const styles = useStyles();
  const [typing, setTyping] = useState(false);
  const pad = useSignaturePad({ onChange, onDrawingChange, testID: `${testID}-pad` });

  function toggle() {
    pad.clear();
    onChange(NO_SIGNATURE);
    setTyping((t) => !t);
  }

  return (
    <View style={styles.wrap}>
      {typing && signer ? (
        <>
          <Text style={styles.label}>Per firmare scrivi: {signer}</Text>
          <TextInput
            testID={`${testID}-typed-input`}
            aria-label={`Per firmare scrivi: ${signer}`}
            value={value.typed_name ?? ""}
            onChangeText={(typed_name) => onChange({ ...NO_SIGNATURE, typed_name })}
            autoFocus
            autoCorrect={false}
            autoCapitalize="words"
            maxLength={120}
            style={styles.input}
          />
        </>
      ) : (
        <>
          <View style={styles.head}>
            <Text style={styles.label}>Firma qui con il dito</Text>
            {value.paths.length > 0 ? (
              <Pressable testID={`${testID}-clear`} accessibilityRole="button" hitSlop={10} onPress={pad.clear}>
                <Text style={styles.link}>Cancella</Text>
              </Pressable>
            ) : null}
          </View>
          {pad.view}
        </>
      )}
      {signer ? (
        <Pressable testID={`${testID}-toggle`} accessibilityRole="button" onPress={toggle} style={styles.toggle}>
          <Text style={styles.link}>{typing ? "Preferisco disegnare la firma" : "Non riesci a disegnare? Firma scrivendo il nome"}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { gap: spacing.md, marginTop: spacing.md },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.onSurface },
  link: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.brandPrimary, fontWeight: "600" },
  toggle: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  input: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: spacing.lg,
    fontFamily: fonts.text,
    fontSize: fontSize.lg,
    color: c.onSurface,
  },
}));
