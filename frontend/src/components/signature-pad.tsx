import { useMemo, useRef, useState } from "react";
import { LayoutChangeEvent, PanResponder, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { makeStyles, radius, useTheme } from "@/src/theme";

export type SignatureValue = { paths: string[]; width: number; height: number; typed_name?: string };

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
  const currentRef = useRef("");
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
          currentRef.current = `M${x.toFixed(1)},${y.toFixed(1)}`;
          setCurrent(currentRef.current);
        },
        onPanResponderMove: (e) => {
          const { locationX: x, locationY: y } = e.nativeEvent;
          currentRef.current += ` L${x.toFixed(1)},${y.toFixed(1)}`;
          setCurrent(currentRef.current);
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
    let stroke = currentRef.current;
    if (!stroke) return;
    // a single tap becomes a dot
    if (!stroke.includes("L")) stroke += ` l0.5,0.5`;
    pathsRef.current = [...pathsRef.current, stroke];
    currentRef.current = "";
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
    borderColor: c.borderStrong,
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
