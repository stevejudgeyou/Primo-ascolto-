// La testa con l'albero in fondo alle schermate con poco testo, sopra un prato sfumato che continua sotto i bottoni.
// Usa solo lo spazio rimasto libero: se non basta non si disegna, così non è mai tagliata e non copre mai il testo.
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { usePanelTree, useWide } from "@/src/components/desktop";
import { Ground } from "@/src/components/ground";
import { PIVOT_X, Tree, treeHeight } from "@/src/components/tree";
import { spacing } from "@/src/theme";

const MIN_TREE = 80; // più piccola di così sembrerebbe un francobollo (80 = iPhone nel browser, con le barre aperte)
const MAX_WIDTH = 330;

/**
 * Va messa per ultima dentro una ScrollView con `contentContainerStyle` che ha `flexGrow: 1` e il margine laterale
 * `spacing.xl`.
 */
export function HeadScene({ growth, testID }: { growth: number; testID: string }) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const view = useRef<ComponentRef<typeof View>>(null);
  // Nel browser la prima misura può arrivare mentre i caratteri si stanno ancora caricando, con il testo più corto:
  // l'albero risultava troppo grande e copriva l'ultima riga. Si rimisura poco dopo.
  useEffect(() => {
    if (!box.height) return;
    const timer = setTimeout(
      () =>
        view.current?.measure((_x, _y, w, h) =>
          setBox((b) => (b.width === w && b.height === h ? b : { width: w, height: h })),
        ),
      250,
    );
    return () => clearTimeout(timer);
  }, [box]);
  const width = Math.floor(Math.min(box.width * 0.8, MAX_WIDTH, box.height / treeHeight(1, growth)));
  const fits = treeHeight(width, growth) >= MIN_TREE;
  usePanelTree(growth);
  if (useWide()) return null; // su computer la testa è nel riquadro a destra
  return (
    <View
      ref={view}
      style={{ flexGrow: 1, marginHorizontal: -spacing.xl, alignItems: "center" }}
      onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      <Ground height={Math.min(box.height, 260)} />
      {fits ? (
        <View style={{ position: "absolute", bottom: 0, marginLeft: -(PIVOT_X - 0.5) * 2 * width }}>
          <Tree width={width} frameWidth={width} growth={growth} leaves testID={testID} />
        </View>
      ) : null}
    </View>
  );
}
