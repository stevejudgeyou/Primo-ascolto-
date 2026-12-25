// Decorazioni di Natale dell'albero (vedi tree.tsx): stella in cima e fili di lucine.
// Le palline invece sono già disegnate nelle immagini x00-x20 in assets/tree.
//
// Si vedono dal 1° dicembre all'8 gennaio compreso (scelta di Stefano, 25 dicembre 2026),
// secondo la data del telefono: dal 9 gennaio l'albero torna normale da solo.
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
import Svg, { Path } from "react-native-svg";

/** Vero dal 1° dicembre all'8 gennaio compreso. `now` serve solo ai test. */
export function isChristmas(now: Date = new Date()) {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= 8);
}

/** Riquadro della chioma, in punti. `peakX` è dove la chioma è più alta. */
export type Crown = { left: number; top: number; width: number; height: number; peakX: number };

const LED_COLORS = ["#ffd45e", "#f0705a", "#8cc8f5", "#fff3c4", "#c9aef0"];
const WIRE = "#3d5a52";
// Tre fili che scendono sulla chioma, in proporzione al suo riquadro:
// inizio, punto che tira la curva verso il basso, fine e numero di lucine.
const STRANDS = [
  { from: [0.27, 0.2], pull: [0.55, 0.52], to: [0.83, 0.24], lights: 4 },
  { from: [0.08, 0.46], pull: [0.5, 0.86], to: [0.93, 0.5], lights: 6 },
  { from: [0.09, 0.74], pull: [0.45, 1.12], to: [0.9, 0.78], lights: 5 },
] as const;

const along = (a: number, b: number, c: number, t: number) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;

// Lucine: posizione sulla chioma (0-1), distribuite lungo i fili
const LEDS = STRANDS.flatMap(({ from, pull, to, lights }) =>
  Array.from({ length: lights }, (_, i) => {
    const t = (i + 0.5) / lights;
    return [along(from[0], pull[0], to[0], t), along(from[1], pull[1], to[1], t)] as const;
  }),
);

/** Fili di lucine che si accendono e si spengono piano (ciclo di 4 secondi, mai lampeggi). */
export function Garland({ crown }: { crown: Crown }) {
  const { width: w, height: h } = crown;
  const size = Math.max(3.5, w / 34);
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: crown.left, top: crown.top, width: w, height: h }}>
      <Svg width={w} height={h}>
        {STRANDS.map(({ from, pull, to }) => (
          <Path
            key={from[1]}
            d={`M${from[0] * w} ${from[1] * h}Q${pull[0] * w} ${pull[1] * h} ${to[0] * w} ${to[1] * h}`}
            stroke={WIRE}
            strokeWidth={Math.max(0.8, w / 220)}
            fill="none"
          />
        ))}
      </Svg>
      {LEDS.map(([x, y], i) => (
        <Led key={i} x={x * w} y={y * h} size={size} color={LED_COLORS[i % LED_COLORS.length]} delay={((i * 0.7) % 4) * 1000} />
      ))}
    </View>
  );
}

// Stella a cinque punte in un quadrato 100x100; la metà in ombra segue lo stile dell'albero
const STAR = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 21 : 46;
  const a = (i * Math.PI) / 5;
  return [50 + r * Math.sin(a), 52 - r * Math.cos(a)];
});
const outline = (points: number[][]) => `M${points.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L")}Z`;

/** La stella in cima alla chioma: resta dentro il riquadro dell'albero, così non copre il testo sopra. */
export function Star({ crown }: { crown: Crown }) {
  const size = Math.max(15, crown.width * 0.15);
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: crown.peakX - size / 2, top: crown.top }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Path d={outline(STAR)} fill="#ffd45e" />
        <Path d={outline([...STAR.slice(0, 6), [50, 52]])} fill="#e8a93a" />
        <Path d={outline(STAR)} fill="none" stroke="#7a5520" strokeWidth={5} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

function Led({
  x,
  y,
  size,
  color,
  delay,
}: {
  x: number;
  y: number;
  size: number;
  color: string;
  delay: number;
}) {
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
      withRepeat(
        withTiming(1, { duration: 2000, easing: Easing.inOut(Easing.sin) }),
        -1,
        true,
      ),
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
