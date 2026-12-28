// La pagina che si vede mentre i dati arrivano, o quando non arrivano (rete assente, server fermo).
// C'è sempre un modo per tornare indietro e per riprovare; nelle schermate della persona anche il 112.
import { ComponentType, createContext, ReactNode, useCallback, useContext, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { h1 } from "@/src/a11y";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { fonts, makeStyles, spacing, useTheme } from "@/src/theme";

const Retry = createContext<(() => void) | null>(null);

/** Una schermata che "Riprova" fa ripartire da capo. Si usa solo finché i dati non ci sono: non si perde niente di scritto. */
export function retryable(Screen: ComponentType) {
  return function Retryable() {
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => setAttempt((n) => n + 1), []);
    return (
      <Retry.Provider value={retry}>
        <Screen key={attempt} />
      </Retry.Provider>
    );
  };
}

/** `emergency`: aggiunge in fondo la riga del 112 (tutte le schermate della persona). `children`: una frase al posto dell'attesa. */
export function LoadScreen({ error, emergency, children, testID }: { error?: string; emergency?: boolean; children?: ReactNode; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const retry = useContext(Retry);
  return (
    <View style={styles.root} testID={`${testID}-loading`}>
      <TopBar testID={`${testID}-loading-topbar`} />
      <View style={styles.center}>
        {error ? (
          <>
            <Text {...h1} style={styles.title}>Non riusciamo ad aprire questa pagina</Text>
            <ErrorText testID={`${testID}-load-error`} message={error} center />
            {retry ? (
              <View style={styles.button}>
                <PrimaryButton testID={`${testID}-retry-button`} label="Riprova" onPress={retry} />
              </View>
            ) : null}
          </>
        ) : (
          (children ?? <ActivityIndicator color={colors.brandPrimary} accessibilityLabel="Sto caricando" />)
        )}
      </View>
      {emergency ? <Footer plain emergencyID={`${testID}-loading-112`} /> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.lg },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 32, color: c.onSurface, textAlign: "center" },
  button: { alignSelf: "stretch", maxWidth: 420, width: "100%", marginHorizontal: "auto" },
}));
