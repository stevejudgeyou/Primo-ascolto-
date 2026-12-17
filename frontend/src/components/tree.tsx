// Albero stilizzato in alto nell'app (disegno approvato da Stefano, dicembre 2026).
// È il simbolo di Primo Ascolto: cresce mentre la persona racconta (`growth`, da 0 a 1)
// e fiorisce quando lo psicologo accetta la richiesta (`bloom`).
// A dicembre ha palline e, nella versione grande, lucine colorate che si
// accendono e spengono piano (ciclo di 4 secondi, mai lampeggi). Con
// "riduci movimento" attivo sul telefono le lucine restano accese e ferme.
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, G, Line, Path } from "react-native-svg";

const VB_W = 220;
const VB_H = 110;

const TRUNK = "#7a6a55";
const LEAF = "#8fae98";
const LEAF_LIGHT = "#c5d6c9";
const LEAF_DARK = "#5f8a6e";
const RED = "#d0705e";
const GOLD = "#e0b04a";
const BLOSSOM = "#f1c9cf";
const BLOSSOM_CORE = "#d98f9c";

// Fiori sulla chioma quando lo psicologo ha accettato
const BLOSSOMS: [number, number][] = [
  [40, 30], [62, 34], [88, 26], [104, 36], [126, 26], [150, 32], [164, 24], [170, 60], [76, 40],
];
// Punto da cui cresce la chioma (dove il ramo principale la tocca)
const CROWN_X = 120;
const CROWN_Y = 46;

const BALLS: [number, number, number, string][] = [
  [52, 44, 9, RED],
  [80, 46, 12, GOLD],
  [112, 46, 9, RED],
  [168, 64, 8, GOLD],
];

const LED_COLORS = ["#f2c14e", "#e07a66", "#7fb6e0", "#f6f1d0", "#b9a0e0"];
const LEDS: [number, number, number][] = [
  [30, 38, 0.0], [44, 30, 0.7], [58, 22, 1.4], [74, 18, 2.1], [90, 13, 2.8], [108, 12, 3.5],
  [124, 16, 0.2], [140, 20, 0.9], [156, 22, 1.6], [168, 30, 2.3], [150, 42, 3.0], [128, 44, 3.7],
  [100, 45, 0.4], [72, 44, 1.1], [46, 43, 1.8], [156, 60, 2.5], [172, 56, 3.2],
];

/** Vero a dicembre. `now` serve solo ai test. */
export function isChristmas(now: Date = new Date()) {
  return now.getMonth() === 11;
}

export function Tree({
  width,
  festive = isChristmas(),
  lights = true,
  growth = 1,
  bloom = false,
  testID,
}: {
  width: number;
  festive?: boolean;
  /** Le lucine si vedono solo nell'albero grande: in quello piccolo sarebbero puntini. */
  lights?: boolean;
  /** Quanto è cresciuto: 0 = germoglio, 1 = albero intero. */
  growth?: number;
  /** Fiori sulla chioma. */
  bloom?: boolean;
  testID?: string;
}) {
  const height = (width * VB_H) / VB_W;
  const scale = width / VB_W;
  const g = Math.max(0, Math.min(1, growth));
  const crown = 0.45 + 0.55 * g; // la chioma parte piccola e si allarga
  const grown = g >= 1;
  return (
    <View style={{ width, height }} testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height} viewBox={`0 0 ${VB_W} ${VB_H}`}>
        <G transform={`translate(${CROWN_X * (1 - crown)} ${CROWN_Y * (1 - crown)}) scale(${crown})`}>
          <Path d="M22 36 C22 20 48 12 70 16 C86 4 116 4 132 14 C152 10 174 18 172 32 C172 44 150 48 132 44 L48 44 C30 46 22 42 22 36Z" fill={LEAF} />
          {g >= 0.6 ? <Path d="M60 22 C74 14 96 14 106 20 C92 26 72 26 60 22Z" fill={LEAF_LIGHT} /> : null}
        </G>
        <G fill="none" stroke={TRUNK} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M176 102 C170 90 156 88 150 78 C144 68 150 60 138 52 C128 46 116 48 106 44" strokeWidth={8.5} />
          {g >= 0.3 ? <Path d="M142 56 C132 50 128 44 130 40" strokeWidth={3.2} /> : null}
          {grown ? <Path d="M118 47 C100 46 80 46 60 42" strokeWidth={3} /> : null}
          {g >= 0.45 ? <Path d="M152 80 C160 74 166 66 166 58" strokeWidth={3} /> : null}
        </G>
        {g >= 0.45 ? <Path d="M148 64 C156 54 176 52 184 58 C178 66 160 68 148 64Z" fill={LEAF_DARK} /> : null}
        <Path d="M150 106 L200 106" stroke={LEAF_LIGHT} strokeWidth={2.4} strokeLinecap="round" />
        {bloom
          ? BLOSSOMS.map(([x, y]) => (
              <G key={`b-${x}-${y}`}>
                <Circle cx={x} cy={y} r={3.6} fill={BLOSSOM} />
                <Circle cx={x} cy={y} r={1.3} fill={BLOSSOM_CORE} />
              </G>
            ))
          : null}
        {festive && grown && !bloom
          ? BALLS.map(([x, y, l, c]) => (
              <G key={`${x}-${y}`}>
                <Line x1={x} y1={y} x2={x} y2={y + l} stroke={TRUNK} strokeWidth={0.7} />
                <Circle cx={x} cy={y + l + 3} r={3} fill={c} />
              </G>
            ))
          : null}
      </Svg>
      {festive && lights && grown && !bloom
        ? LEDS.map(([x, y, delay], i) => (
            <Led key={i} x={x * scale} y={y * scale} size={Math.max(3, 3.4 * scale)} color={LED_COLORS[i % LED_COLORS.length]} delay={delay * 1000} />
          ))
        : null}
    </View>
  );
}

function Led({ x, y, size, color, delay }: { x: number; y: number; size: number; color: string; delay: number }) {
  const reduceMotion = useReducedMotion();
  const glow = useSharedValue(reduceMotion ? 0.9 : 0.25);

  useEffect(() => {
    if (reduceMotion) {
      glow.value = 0.9;
      return;
    }
    // 2 s per accendersi e 2 s per spegnersi: luce morbida, niente lampeggi.
    glow.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: 2000, easing: Easing.inOut(Easing.sin) }), -1, true),
    );
  }, [delay, glow, reduceMotion]);

  const style = useAnimatedStyle(() => ({ opacity: glow.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: x - size / 2,
          top: y - size / 2,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          shadowColor: color,
          shadowOpacity: 0.9,
          shadowRadius: size,
          shadowOffset: { width: 0, height: 0 },
        },
        style,
      ]}
    />
  );
}
