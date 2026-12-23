// La testa con l'albero in fondo alle schermate con poco testo, sopra un prato sfumato che continua sotto i bottoni.
// Usa solo lo spazio rimasto libero: se non basta non si disegna, così non è mai tagliata e non copre mai il testo.
import { useState } from "react";
import { View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { PIVOT_X, Tree, treeHeight } from "@/src/components/tree";
import { GROUND, spacing } from "@/src/theme";

const MIN_TREE = 100; // più piccola di così sembrerebbe un francobollo
const MAX_WIDTH = 330;

/**
 * Va messa per ultima dentro una ScrollView con `contentContainerStyle` che ha `flexGrow: 1` e il margine laterale
 * `spacing.xl`.
 */
export function HeadScene({ growth, testID }: { growth: number; testID: string }) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const width = Math.floor(Math.min(box.width * 0.8, MAX_WIDTH, box.height / treeHeight(1, growth)));
  const fits = treeHeight(width, growth) >= MIN_TREE;
  return (
    <View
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

/** Terreno: una sfumatura verde che sale dal basso e svanisce nello sfondo. */
export function Ground({ height }: { height: number }) {
  if (height <= 0) return null;
  return (
    <Svg width="100%" height={height} style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
      <Defs>
        <LinearGradient id="ground" x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor={GROUND} stopOpacity={1} />
          <Stop offset="1" stopColor={GROUND} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height={height} fill="url(#ground)" />
    </Svg>
  );
}
