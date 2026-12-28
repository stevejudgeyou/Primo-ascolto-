import { useMemo, useRef, useState } from "react";
import { LayoutChangeEvent, PanResponder, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { makeStyles, radius, useTheme } from "@/src/theme";

export type SignatureValue = { paths: string[]; width: number; height: number; typed_name?: string };

type Point = [number, number];

/**
 * Il telefono manda pochi punti quando il dito va veloce: unendoli con linee dritte la firma viene spigolosa.
 * Aggiunge punti lungo una curva che passa per tutti quelli toccati (Catmull-Rom centripeta).
 * Restano solo comandi M e L, che sono quelli che sa leggere il PDF del consenso.
 */
export function smoothPath(pts: Point[]): string {
  const at = (p: Point) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  const straight = `M${pts.map(at).join(" L")}`;
  if (pts.length < 3) return straight;
  const out: Point[] = [pts[0]];
  const knot = (a: Point, b: Point) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]));
  for (let i = 0; i < pts.length - 1; i++) {
    const [p1, p2] = [pts[i], pts[i + 1]];
    // Agli estremi il punto che manca è lo specchio di quello vicino
    const p0: Point = pts[i - 1] ?? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
    const p3: Point = pts[i + 2] ?? [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
    const steps = Math.min(8, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 5));
    const t1 = knot(p0, p1);
    const t2 = t1 + knot(p1, p2);
    const t3 = t2 + knot(p2, p3);
    for (let s = 1; s < steps; s++) {
      const t = t1 + ((t2 - t1) * s) / steps;
      const mix = (a: Point, b: Point, ta: number, tb: number): Point =>
        tb === ta ? a : [a[0] + ((b[0] - a[0]) * (t - ta)) / (tb - ta), a[1] + ((b[1] - a[1]) * (t - ta)) / (tb - ta)];
      const a1 = mix(p0, p1, 0, t1);
      const a2 = mix(p1, p2, t1, t2);
      const a3 = mix(p2, p3, t2, t3);
      out.push(mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2));
    }
    out.push(p2);
  }
  const d = `M${out.map(at).join(" L")}`;
  return d.length < 19000 ? d : straight; // il server accetta al massimo 20.000 caratteri per tratto
}

export function useSignaturePad({
  onChange,
  onDrawingChange,
  testID,
}: {
  onChange: (value: SignatureValue) => void;
  onDrawingChange?: (drawing: boolean) => void;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [paths, setPaths] = useState<string[]>([]);
  const [current, setCurrent] = useState("");
  const points = useRef<Point[]>([]);
  const pathsRef = useRef<string[]>([]);
  const size = useRef({ width: 0, height: 0 });

  // I gestori leggono i ref solo durante il tocco, non durante il disegno della schermata.
  /* eslint-disable react-hooks/refs */
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          onDrawingChange?.(true);
          const { locationX: x, locationY: y } = e.nativeEvent;
          points.current = [[x, y]];
          setCurrent(smoothPath(points.current));
        },
        onPanResponderMove: (e) => {
          const { locationX: x, locationY: y } = e.nativeEvent;
          const last = points.current[points.current.length - 1];
          if (last && last[0] === x && last[1] === y) return;
          points.current.push([x, y]);
          setCurrent(smoothPath(points.current));
        },
        onPanResponderRelease: () => finish(),
        onPanResponderTerminate: () => finish(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  /* eslint-enable react-hooks/refs */

  function finish() {
    onDrawingChange?.(false);
    if (!points.current.length) return;
    let stroke = smoothPath(points.current);
    // a single tap becomes a dot
    if (!stroke.includes("L")) stroke += ` l0.5,0.5`;
    pathsRef.current = [...pathsRef.current, stroke];
    points.current = [];
    setPaths(pathsRef.current);
    setCurrent("");
    onChange({ paths: pathsRef.current, ...size.current });
  }

  return {
    paths,
    clear: () => {
      pathsRef.current = [];
      setPaths([]);
      onChange({ paths: [], ...size.current });
    },
    view: (
      <View
        testID={testID}
        style={styles.pad}
        onLayout={(e: LayoutChangeEvent) => {
          size.current = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height };
        }}
        {...responder.panHandlers}
      >
        <Svg width="100%" height="100%" pointerEvents="none">
          {[...paths, current].filter(Boolean).map((d, i) => (
            <Path key={i} d={d} stroke={colors.onSurface} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          ))}
        </Svg>
        <View pointerEvents="none" style={styles.baseline} />
      </View>
    ),
  };
}

const useStyles = makeStyles((c) => ({
  pad: {
    height: 180,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceSecondary,
    overflow: "hidden",
  },
  baseline: {
    position: "absolute",
    left: 24,
    right: 24,
    bottom: 40,
    height: 1,
    backgroundColor: c.border,
  },
}));
