import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { GROUND } from "@/src/theme";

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
