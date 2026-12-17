// Albero di Radura (scelto da Stefano, 17 dicembre 2026): un albero con il tronco
// a trecce che si attorcigliano, chioma a cupola fatta di tante foglioline e una
// piccola isola di prato, in stile cel-shading (pochi toni netti e contorno scuro).
//
// Le immagini in assets/tree sono ricavate dal modello 3D di prova
// (https://claude.ai/artifact/Uh2znUD1gHxQaCKMPLB9TZ), sempre visto di fronte:
// così l'app resta leggera e va bene su tutti i telefoni.
//
// - `growth` va da 0 (germoglio, al benvenuto) a 1 (albero pieno). Ci sono 11
//   immagini (ogni 0,1) e fra una e l'altra si passa con una dissolvenza.
//   Le tappe del percorso sono in `JOURNEY`.
// - `bloom`: l'albero fiorisce quando lo psicologo accetta la richiesta.
// - Quando cambia schermata l'albero riparte da dove era rimasto e cresce piano
//   (1,8 secondi). Con "riduci movimento" attivo sul telefono cambia senza animazione.
// - A dicembre ha le palline e, quando è grande, lucine che si accendono e
//   spengono piano (ciclo di 4 secondi, mai lampeggi).
// - `leaves`: se si tocca l'albero si scuote e scendono foglioline verde vivo che
//   si posano sul prato (circa 3 secondi). Con "riduci movimento" non succede nulla.
// - Se la persona torna indietro o esce, l'albero resta com'era: non "perde" mai nulla.
import { useEffect, useRef, useState } from "react";
import { Image, Pressable } from "react-native";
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

const clamp = (v: number) => Math.max(0, Math.min(1, v));

// Albero a 21 tappe di crescita (ogni 0,05), sfondo trasparente. Il prato è un
// livello a parte, uguale per tutte, così le immagini pesano meno.
const ISLAND = require("@/assets/tree/island.png");
const PLAIN = [
  require("@/assets/tree/g00.png"),
  require("@/assets/tree/g01.png"),
  require("@/assets/tree/g02.png"),
  require("@/assets/tree/g03.png"),
  require("@/assets/tree/g04.png"),
  require("@/assets/tree/g05.png"),
  require("@/assets/tree/g06.png"),
  require("@/assets/tree/g07.png"),
  require("@/assets/tree/g08.png"),
  require("@/assets/tree/g09.png"),
  require("@/assets/tree/g10.png"),
  require("@/assets/tree/g11.png"),
  require("@/assets/tree/g12.png"),
  require("@/assets/tree/g13.png"),
  require("@/assets/tree/g14.png"),
  require("@/assets/tree/g15.png"),
  require("@/assets/tree/g16.png"),
  require("@/assets/tree/g17.png"),
  require("@/assets/tree/g18.png"),
  require("@/assets/tree/g19.png"),
  require("@/assets/tree/g20.png"),
];
// A dicembre: le palline compaiono quando la chioma è aperta (dalla tappa 3).
const FESTIVE_FROM = 3;
const FESTIVE = [
  require("@/assets/tree/x03.png"),
  require("@/assets/tree/x04.png"),
  require("@/assets/tree/x05.png"),
  require("@/assets/tree/x06.png"),
  require("@/assets/tree/x07.png"),
  require("@/assets/tree/x08.png"),
  require("@/assets/tree/x09.png"),
  require("@/assets/tree/x10.png"),
  require("@/assets/tree/x11.png"),
  require("@/assets/tree/x12.png"),
  require("@/assets/tree/x13.png"),
  require("@/assets/tree/x14.png"),
  require("@/assets/tree/x15.png"),
  require("@/assets/tree/x16.png"),
  require("@/assets/tree/x17.png"),
  require("@/assets/tree/x18.png"),
  require("@/assets/tree/x19.png"),
  require("@/assets/tree/x20.png"),
];
const BLOOM = require("@/assets/tree/g20-bloom.png");
const BLOOM_FESTIVE = require("@/assets/tree/x20-bloom.png");

// Proporzioni delle immagini (larghezza 480, altezza 680).
const ASPECT = 680 / 480;
// Dove inizia il disegno a ogni tappa (quota dall'alto, 0-1): serve per non
// lasciare spazio vuoto sopra l'albero quando è piccolo.
const TOPS = [
  0.522, 0.499, 0.472, 0.449, 0.422, 0.397, 0.372, 0.346, 0.321, 0.296, 0.269,
  0.244, 0.218, 0.191, 0.166, 0.141, 0.115, 0.082, 0.056, 0.028, 0.003,
];
// Quota del prato nell'immagine, dove si posano le foglioline.
const LAWN = 0.8;
// Lucine sulla chioma piena: [x, y] in proporzione all'immagine.
const LED_SPOTS: [number, number][] = [
  [0.2, 0.3],
  [0.32, 0.36],
  [0.46, 0.33],
  [0.6, 0.37],
  [0.74, 0.31],
  [0.28, 0.2],
  [0.52, 0.17],
  [0.7, 0.21],
  [0.4, 0.26],
];
const LED_COLORS = ["#f2c14e", "#e07a66", "#7fb6e0", "#f6f1d0", "#b9a0e0"];
/** Verdi vivi: le foglioline sono fresche, non secche. */
const LEAF_COLORS = ["#4fae66", "#7cc98a", "#3f9a58", "#6cc07f"];
const LEAF_EDGE = "#2f6b44";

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
  lights?: boolean;
  growth?: number;
  bloom?: boolean;
  memory?: string;
  leaves?: boolean;
  testID?: string;
}) {
  const reduceMotion = useReducedMotion();
  const g = useGrowth(growth, memory);
  const [drops, setDrops] = useState<Drop[]>([]);
  const nextId = useRef(0);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${shake.value * 2.5}deg` }],
  }));

  // Si passa da una tappa all'altra senza dissolvenza: mentre cresce l'albero
  // si allunga a piccoli scatti, come in un disegno animato.
  const step = Math.round(clamp(g) * 20);
  const top = TOPS[step];
  const fullH = width * ASPECT;
  const height = fullH * (1 - top);
  const source =
    step === 20 && bloom
      ? festive
        ? BLOOM_FESTIVE
        : BLOOM
      : festive && step >= FESTIVE_FROM
        ? FESTIVE[step - FESTIVE_FROM]
        : PLAIN[step];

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
        const crownTop = (top + 0.04) * fullH;
        const crownH = Math.max(20, (0.42 - top) * fullH * 0.7);
        const fresh = Array.from({ length: 10 }, (_, i) => ({
          id: nextId.current++,
          x: width * (0.28 + ((i * 37) % 44) / 100),
          y: crownTop + crownH * (0.4 + ((i * 23) % 50) / 100) - top * fullH,
          dx: (i % 2 ? 1 : -1) * (10 + ((i * 13) % 18)),
          delay: 120 + i * 80,
          color: LEAF_COLORS[i % LEAF_COLORS.length],
        }));
        setDrops((d) => [...d.slice(-20), ...fresh]);
      }}
      style={{ width, height, overflow: "hidden" }}
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={ISLAND}
        style={{
          position: "absolute",
          left: 0,
          bottom: 0,
          width,
          height: fullH,
        }}
      />
      <Animated.View
        style={[
          {
            position: "absolute",
            left: 0,
            bottom: 0,
            width,
            height: fullH,
            transformOrigin: "50% 90%",
          },
          shakeStyle,
        ]}
      >
        <Image
          source={source}
          style={{ position: "absolute", width, height: fullH }}
        />
        {festive && lights && !bloom && g >= 0.95
          ? LED_SPOTS.map(([lx, ly], i) => (
              <Led
                key={i}
                x={lx * width}
                y={ly * fullH}
                size={Math.max(3, width / 60)}
                color={LED_COLORS[i % LED_COLORS.length]}
                delay={((i * 0.7) % 4) * 1000}
              />
            ))
          : null}
      </Animated.View>
      {drops.map((d) => (
        <FallingLeaf
          key={d.id}
          {...d}
          size={Math.max(6, width / 26)}
          groundY={(LAWN - top) * fullH}
          onDone={() => setDrops((all) => all.filter((y) => y.id !== d.id))}
        />
      ))}
    </Pressable>
  );
}

type Drop = {
  id: number;
  x: number;
  y: number;
  dx: number;
  delay: number;
  color: string;
};

/** Una fogliolina che volteggia piano e si posa sul prato, poi sparisce. */
function FallingLeaf({
  x,
  y,
  dx,
  delay,
  color,
  size,
  groundY,
  onDone,
}: Omit<Drop, "id"> & { size: number; groundY: number; onDone: () => void }) {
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
    const v = t.value;
    const fall = Math.min(1, v * 1.15);
    return {
      opacity: v < 0.85 ? 1 : (1 - v) / 0.15,
      transform: [
        { translateX: dx * v + Math.sin(v * Math.PI * 3) * 8 },
        { translateY: Math.max(0, groundY - y - 3) * fall },
        { rotate: `${Math.sin(v * Math.PI * 3) * 40}deg` },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: x - size / 2,
          top: y - size * 0.3,
          width: size,
          height: size * 0.6,
          borderTopLeftRadius: size * 0.6,
          borderBottomRightRadius: size * 0.6,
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
