// Albero di Radura (disegno approvato da Stefano, 17 dicembre 2026): un bonsai
// in stile cel-shading (pochi toni netti e contorno scuro) che cresce mentre la
// persona si avvicina all'incontro con lo psicologo.
//
// - `growth` va da 0 (germoglio, al benvenuto) a 1 (albero pieno). Il tronco si
//   allunga facendo curve; a ogni tappa un ramo nuovo esce dal tronco e in punta
//   si apre una chioma. Le tappe del percorso sono in `JOURNEY`.
// - `bloom`: l'albero fiorisce quando lo psicologo accetta la richiesta.
// - Quando cambia schermata l'albero riparte da dove era rimasto e cresce piano
//   (1,8 secondi). Con "riduci movimento" attivo sul telefono cambia senza animazione.
// - A dicembre ha palline e, nella versione grande, lucine colorate che si
//   accendono e spengono piano (ciclo di 4 secondi, mai lampeggi).
// - `leaves`: se si tocca l'albero, alcune foglioline volteggiano piano e si posano
//   a terra (circa 3 secondi). Con "riduci movimento" non succede nulla.
// - Se la persona torna indietro o esce, l'albero resta com'era: non "perde" mai nulla.
import { useEffect, useRef, useState } from "react";
import { Pressable } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  Path,
  Rect,
} from "react-native-svg";

/** Quanto è cresciuto l'albero in ogni tappa del percorso della persona. */
export const JOURNEY = {
  welcome: 0,
  onboarding: 0.1,
  storyStart: 0.2,
  storyEnd: 0.55,
  review: 0.6,
  choices: 0.7,
  proposal: 0.85,
  accepted: 1,
} as const;

/** Crescita mentre si racconta: da `storyStart` a `storyEnd` (`done` da 0 a 1). */
export function storyGrowth(done: number) {
  const d = Math.max(0, Math.min(1, done));
  return JOURNEY.storyStart + (JOURNEY.storyEnd - JOURNEY.storyStart) * d;
}

// Colori in stile cel-shading: contorno, ombra (grigio-viola), tono medio, luce.
const OUTLINE = "#34503f";
const SHADOW = "#7b8094";
const MID = "#8fbf9f";
const LIGHT = "#c6e0cc";
const BARK_OUT = "#3b2a20";
const BARK = "#7a5a44";
const BARK_LIGHT = "#a8866b";
const GROUND = "#9db5a4";
const RED = "#e07a66";
const GOLD = "#e0b04a";
const BLOSSOM = "#f3c7cf";
const BLOSSOM_CORE = "#d9788a";
const LED_COLORS = ["#f2c14e", "#e07a66", "#7fb6e0", "#f6f1d0", "#b9a0e0"];

const VB_W = 360;
const GROUND_Y = 206;
const VB_BOTTOM = 214;

// Tronco: una curva a "serpente" che sale. Il primo tratto parte sotto la linea
// del terreno ed è nascosto da un ritaglio, così il tronco non va mai sotto terra.
const ROOT = 14;
const TRUNK_LEN = 208.9; // lunghezza della curva sopra il terreno (misurata)
const TRUNK_TOTAL = ROOT + TRUNK_LEN;
const TRUNK =
  "M210 220 L210 206 C192 188 230 172 212 150 C196 130 230 114 210 92 C194 74 224 58 206 36 C200 26 204 18 208 12";
// Strati del tronco: più spesso in basso, più sottile in alto (larghezza, fin dove arriva).
const LAYERS: [number, number][] = [
  [20, 0.34],
  [15, 0.62],
  [11, 0.84],
  [7, 1],
];
// Punti della curva ogni 5% della lunghezza (misurati), per seguire la punta.
const TIP: [number, number][] = [
  [210, 206],
  [205.1, 197],
  [207.1, 186.9],
  [212, 177.6],
  [216.2, 168.1],
  [216.3, 157.8],
  [211.1, 148.8],
  [207.6, 139.1],
  [209.5, 128.9],
  [213.5, 119.3],
  [216.4, 109.3],
  [214.8, 99.1],
  [208.8, 90.6],
  [205.1, 81],
  [206.9, 70.7],
  [210.3, 60.9],
  [212, 50.6],
  [209.2, 40.6],
  [203.9, 31.7],
  [203.5, 21.4],
  [208, 12],
];
// Fin dove arriva il tronco a ogni tappa (crescita 0, 0.2, 0.4, 0.6, 0.8, 1).
const TRUNK_STOPS = [0.3, 0.46, 0.62, 0.77, 0.9, 1];

// Chiome: [tappa (1-5), punto di partenza sul tronco, centro x, centro y, larghezza, altezza]
type Pad = [number, [number, number], number, number, number, number];
const PADS: Pad[] = [
  [1, [216.9, 164], 108, 150, 116, 44],
  [2, [211.1, 148.8], 252, 154, 78, 32],
  [2, [209.5, 128.9], 292, 126, 116, 44],
  [3, [215.6, 113.4], 166, 122, 80, 34],
  [3, [211.5, 93.8], 76, 98, 116, 44],
  [4, [205.4, 83], 250, 98, 80, 34],
  [4, [209.7, 62.9], 290, 70, 108, 42],
  [5, [212, 50.6], 170, 74, 76, 32],
  [5, [208.1, 38.8], 72, 50, 100, 40],
  [5, [203.9, 31.7], 246, 46, 70, 30],
];
// Ogni chioma è fatta di bolle: [spostamento x, spostamento y, raggio], in proporzione.
const BUBBLES: [number, number, number][] = [
  [-0.36, 0.12, 0.42],
  [-0.18, -0.12, 0.5],
  [0.06, -0.22, 0.56],
  [0.28, -0.08, 0.5],
  [0.42, 0.12, 0.4],
  [-0.02, 0.14, 0.52],
  [0.2, 0.16, 0.46],
];

const clamp = (v: number) => Math.max(0, Math.min(1, v));

function trunkFraction(g: number) {
  const x = clamp(g) * 5;
  const i = Math.min(4, Math.floor(x));
  return TRUNK_STOPS[i] + (TRUNK_STOPS[i + 1] - TRUNK_STOPS[i]) * (x - i);
}

function tipAt(f: number): [number, number] {
  const x = clamp(f) * 20;
  const i = Math.min(19, Math.floor(x));
  const k = x - i;
  return [
    TIP[i][0] + (TIP[i + 1][0] - TIP[i][0]) * k,
    TIP[i][1] + (TIP[i + 1][1] - TIP[i][1]) * k,
  ];
}

/** Quanto è spuntato il ramo (0-1) e quanto è aperta la chioma (0-1) della tappa `stage`. */
function padProgress(stage: number, g: number) {
  const at = stage / 5;
  return {
    branch: clamp((g - (at - 0.12)) / 0.07),
    leaves: clamp((g - (at - 0.05)) / 0.05),
  };
}

/** Vero a dicembre. `now` serve solo ai test. */
export function isChristmas(now: Date = new Date()) {
  return now.getMonth() === 11;
}

// Ultima crescita mostrata, per riprendere da lì quando si cambia schermata.
const lastGrowth: Record<string, number> = {};

function useGrowth(target: number, memory: string) {
  const reduceMotion = useReducedMotion();
  const [g, setG] = useState(() => lastGrowth[memory] ?? clamp(target));
  const current = useRef(g);
  useEffect(() => {
    const to = clamp(target);
    lastGrowth[memory] = to;
    const from = current.current;
    const dur = reduceMotion ? 0 : 1800;
    const t0 = Date.now();
    let raf = 0;
    const step = () => {
      const k = dur ? Math.min(1, (Date.now() - t0) / dur) : 1;
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      current.current = from + (to - from) * e;
      setG(current.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, memory, reduceMotion]);
  return g;
}

function Crown({
  cx,
  cy,
  w,
  h,
  festive,
  bloom,
}: {
  cx: number;
  cy: number;
  w: number;
  h: number;
  festive: boolean;
  bloom: boolean;
}) {
  const b = BUBBLES.map(
    ([dx, dy, rf]) => [cx + dx * w, cy + dy * h, rf * h] as const,
  );
  return (
    <G>
      {b.map(([x, y, r], i) => (
        <Circle key={`o${i}`} cx={x} cy={y} r={r + 2.2} fill={OUTLINE} />
      ))}
      {b.map(([x, y, r], i) => (
        <Circle key={`s${i}`} cx={x} cy={y} r={r} fill={SHADOW} />
      ))}
      {b.map(([x, y, r], i) => (
        <Circle
          key={`m${i}`}
          cx={x - r * 0.06}
          cy={y - r * 0.16}
          r={r * 0.82}
          fill={MID}
        />
      ))}
      {b.map(([x, y, r], i) => (
        <Circle
          key={`l${i}`}
          cx={x - r * 0.28}
          cy={y - r * 0.34}
          r={r * 0.38}
          fill={LIGHT}
        />
      ))}
      {festive && !bloom
        ? [-0.3, 0, 0.3].map((dx, i) => {
            const bx = cx + dx * w * 1.1;
            return (
              <G key={`ball${i}`}>
                <Line
                  x1={bx}
                  y1={cy + h * 0.45}
                  x2={bx}
                  y2={cy + h * 0.45 + 9}
                  stroke={OUTLINE}
                  strokeWidth={1}
                />
                <Circle
                  cx={bx}
                  cy={cy + h * 0.45 + 12}
                  r={3.6}
                  fill={i % 2 ? GOLD : RED}
                  stroke={OUTLINE}
                  strokeWidth={1.2}
                />
              </G>
            );
          })
        : null}
      {bloom
        ? [0, 1, 2, 3, 4].map((i) => {
            const fx = cx + (i / 4 - 0.5) * w * 0.7;
            const fy = cy + (i % 2 ? -0.2 : 0.05) * h;
            return (
              <G key={`f${i}`}>
                <Circle
                  cx={fx}
                  cy={fy}
                  r={3.4}
                  fill={BLOSSOM}
                  stroke={OUTLINE}
                  strokeWidth={1}
                />
                <Circle cx={fx} cy={fy} r={1.2} fill={BLOSSOM_CORE} />
              </G>
            );
          })
        : null}
    </G>
  );
}

export function Tree({
  width,
  festive = isChristmas(),
  lights = true,
  growth = 1,
  bloom = false,
  memory = "main",
  leaves: touchLeaves = false,
  testID,
}: {
  width: number;
  festive?: boolean;
  /** Le lucine si vedono solo nell'albero grande: in quello piccolo sarebbero puntini. */
  lights?: boolean;
  /** Quanto è cresciuto: 0 = germoglio, 1 = albero intero (vedi `JOURNEY`). */
  growth?: number;
  /** Fiori sulla chioma. */
  bloom?: boolean;
  /** Nome della "memoria": alberi con lo stesso nome riprendono la crescita l'uno dall'altro. */
  memory?: string;
  /** Toccando l'albero cadono foglioline che si posano a terra. */
  leaves?: boolean;
  testID?: string;
}) {
  const reduceMotion = useReducedMotion();
  const nextId = useRef(0);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${shake.value * 3}deg` }],
  }));
  const [drops, setDrops] = useState<
    {
      id: number;
      x: number;
      y: number;
      dx: number;
      delay: number;
      color: string;
    }[]
  >([]);
  const g = useGrowth(bloom ? 1 : growth, memory);
  const f = trunkFraction(g);
  const [tx, ty] = tipAt(f);
  const crownK = 0.55 + 0.45 * g;
  const shown = PADS.map((p) => ({ p, ...padProgress(p[0], g) }));

  // Si mostra solo la parte alta che serve: l'albero piccolo non lascia spazio vuoto sopra.
  let top = ty - 6 - 30 * crownK;
  for (const { p, leaves } of shown)
    if (leaves > 0) top = Math.min(top, p[3] - p[5] * 0.8);
  top = Math.floor(top - 4);
  const vbH = VB_BOTTOM - top;
  const scale = width / VB_W;
  const height = vbH * scale;

  const leds: [number, number][] = [];
  if (festive && lights && !bloom) {
    for (const { p, leaves } of shown) {
      if (leaves < 1) continue;
      const [, , cx, cy, w, h] = p;
      for (let i = 0; i < 5; i++)
        leds.push([
          cx + (i / 4 - 0.5) * w * 0.8,
          cy + (i % 2 ? -0.18 : 0.1) * h,
        ]);
    }
  }

  return (
    <Pressable
      disabled={!touchLeaves || reduceMotion}
      onPress={() => {
        // L'albero si scuote come mosso dal vento, poi scendono le foglioline.
        shake.value = withSequence(
          withTiming(1, { duration: 90 }),
          withTiming(-0.8, { duration: 140 }),
          withTiming(0.5, { duration: 140 }),
          withTiming(-0.25, { duration: 140 }),
          withTiming(0, { duration: 160 }),
        );
        const spots = shown.filter((s) => s.leaves >= 1).map((s) => s.p);
        const fresh = Array.from({ length: 8 }, (_, i) => {
          const p = spots.length ? spots[i % spots.length] : null;
          const x = p ? p[2] + ((i * 37) % 60) - 30 : tx;
          const y = p ? p[3] + p[5] * 0.3 : ty;
          return {
            id: nextId.current++,
            x: x * scale,
            y: (y - top) * scale,
            dx: (i % 2 ? 1 : -1) * (12 + ((i * 13) % 18)),
            delay: 120 + i * 80,
            color: LEAF_COLORS[i % LEAF_COLORS.length],
          };
        });
        setDrops((d) => [...d.slice(-16), ...fresh]);
      }}
      style={{ width, height }}
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View
        style={[{ width, height, transformOrigin: "58% 100%" }, shakeStyle]}
      >
        <Svg width={width} height={height} viewBox={`0 ${top} ${VB_W} ${vbH}`}>
          <Defs>
            <ClipPath id="above-ground">
              <Rect
                x={0}
                y={top - 10}
                width={VB_W}
                height={GROUND_Y - top + 10}
              />
            </ClipPath>
          </Defs>
          {/* Rami (sotto le chiome) */}
          {shown.map(({ p, branch }, i) => {
            if (branch <= 0) return null;
            const [, [sx, sy], ex, ey, , h] = p;
            const d = `M${sx} ${sy} Q${(sx + ex) / 2} ${Math.min(sy, ey) - 14} ${ex} ${ey + h * 0.2}`;
            const len = Math.hypot(ex - sx, ey - sy) * 1.15;
            const dash = `${len * branch} ${len * 2}`;
            return (
              <G key={`br${i}`}>
                <Path
                  d={d}
                  fill="none"
                  stroke={BARK_OUT}
                  strokeWidth={8}
                  strokeLinecap="round"
                  strokeDasharray={dash}
                />
                <Path
                  d={d}
                  fill="none"
                  stroke={BARK}
                  strokeWidth={4.5}
                  strokeLinecap="round"
                  strokeDasharray={dash}
                />
              </G>
            );
          })}
          {/* Tronco */}
          <G clipPath="url(#above-ground)">
            {[0, 1, 2].map((tone) =>
              LAYERS.map(([w, upTo]) => {
                const v = ROOT + Math.min(f, upTo) * TRUNK_LEN;
                const props =
                  tone === 0
                    ? { stroke: BARK_OUT, strokeWidth: w + 4.5 }
                    : tone === 1
                      ? { stroke: BARK, strokeWidth: w }
                      : {
                          stroke: BARK_LIGHT,
                          strokeWidth: w * 0.38,
                          transform: `translate(${-w * 0.22} 0)`,
                        };
                return (
                  <Path
                    key={`t${tone}-${w}`}
                    d={TRUNK}
                    fill="none"
                    strokeLinecap="round"
                    strokeDasharray={`${v} ${TRUNK_TOTAL}`}
                    {...props}
                  />
                );
              }),
            )}
          </G>
          <Path
            d={`M150 ${GROUND_Y} L270 ${GROUND_Y}`}
            stroke={GROUND}
            strokeWidth={3}
            strokeLinecap="round"
          />
          {/* Chiome: si aprono con un piccolo rimbalzo */}
          {shown.map(({ p, leaves }, i) => {
            if (leaves <= 0) return null;
            const [, , cx, cy, w, h] = p;
            const k = leaves < 1 ? leaves * (1.08 - 0.08 * leaves) : 1;
            return (
              <G
                key={`pad${i}`}
                opacity={Math.min(1, leaves * 1.5)}
                transform={`translate(${cx} ${cy + h * 0.3}) scale(${k}) translate(${-cx} ${-(cy + h * 0.3)})`}
              >
                <Crown
                  cx={cx}
                  cy={cy}
                  w={w}
                  h={h}
                  festive={festive && leaves >= 1}
                  bloom={bloom}
                />
              </G>
            );
          })}
          {/* Chioma in cima, segue la punta del tronco */}
          <G transform={`translate(${tx} ${ty - 6}) scale(${crownK})`}>
            <Crown
              cx={0}
              cy={0}
              w={96}
              h={40}
              festive={festive}
              bloom={bloom}
            />
          </G>
        </Svg>
      </Animated.View>
      {leds.map(([x, y], i) => (
        <Led
          key={i}
          x={x * scale}
          y={(y - top) * scale}
          size={Math.max(3, 4 * scale)}
          color={LED_COLORS[i % LED_COLORS.length]}
          delay={((i * 0.7) % 4) * 1000}
        />
      ))}
      {drops.map((d) => (
        <FallingLeaf
          key={d.id}
          {...d}
          groundY={(GROUND_Y - top) * scale}
          onDone={() => setDrops((all) => all.filter((x) => x.id !== d.id))}
        />
      ))}
    </Pressable>
  );
}

/** Verdi vivi: le foglioline sono fresche, non secche. */
const LEAF_COLORS = ["#7cc98a", "#a6dcae", "#5fb877", "#8fd19b"];
const LEAF_EDGE = "#3f7d55";

/** Una fogliolina che volteggia piano e si posa a terra, poi sparisce. */
function FallingLeaf({
  x,
  y,
  dx,
  delay,
  color,
  groundY,
  onDone,
}: {
  x: number;
  y: number;
  dx: number;
  delay: number;
  color: string;
  groundY: number;
  onDone: () => void;
}) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(
      delay,
      withTiming(1, { duration: 2600, easing: Easing.out(Easing.quad) }),
    );
    const timer = setTimeout(onDone, delay + 3200);
    return () => clearTimeout(timer);
  }, [delay, onDone, t]);
  const style = useAnimatedStyle(() => {
    const k = t.value;
    const fall = Math.min(1, k * 1.15);
    return {
      opacity: k < 0.85 ? 1 : (1 - k) / 0.15,
      transform: [
        { translateX: dx * k + Math.sin(k * Math.PI * 3) * 8 },
        { translateY: (groundY - y - 3) * fall },
        { rotate: `${Math.sin(k * Math.PI * 3) * 40}deg` },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: x - 5,
          top: y - 3,
          width: 10,
          height: 6,
          borderTopLeftRadius: 6,
          borderBottomRightRadius: 6,
          backgroundColor: color,
          borderWidth: 0.8,
          borderColor: LEAF_EDGE,
        },
        style,
      ]}
    />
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
