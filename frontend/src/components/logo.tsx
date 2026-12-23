// Logo di AscoltaMente (scelto da Stefano, 23 dicembre 2026): la testa con l'albero,
// la stessa scena che apre l'app, semplificata perché si legga anche in piccolo.
// Lo stesso disegno è in docs/logo/ascoltamente-logo.svg; le icone in assets/images
// vengono da docs/logo/ascoltamente-icona.svg.
import { View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from "react-native-svg";

export function LogoMark({ size, testID }: { size: number; testID?: string }) {
  return (
    <View style={{ width: size, height: size }} testID={testID} accessibilityRole="image" accessibilityLabel="AscoltaMente">
      <Svg width={size} height={size} viewBox="0 0 170 170">
        <Defs>
          <ClipPath id="cerchio">
            <Circle cx={85} cy={85} r={80} />
          </ClipPath>
          <ClipPath id="testa">
            <Path d="M332 300 C352 250 348 190 312 158 C278 128 205 114 152 132 C116 146 98 174 96 204 C95 214 92 222 86 228 C80 240 66 260 60 274 C56 284 63 291 76 291 C84 292 88 296 90 300 Z" />
          </ClipPath>
        </Defs>
        <Circle cx={85} cy={85} r={80} fill="#e3ecdd" />
        <G clipPath="url(#cerchio)">
          <G transform="translate(0 9)">
            <G transform="translate(-3 27) scale(0.43)">
              <G clipPath="url(#testa)">
                <Rect y={90} width={400} height={230} fill="#a7c79a" />
                <Path d="M250 110 C320 130 360 200 345 300 L260 300 C285 250 290 175 250 110 Z" fill="#86a98a" />
              </G>
              <Path d="M332 300 C352 250 348 190 312 158 C278 128 205 114 152 132 C116 146 98 174 96 204 C95 214 92 222 86 228 C80 240 66 260 60 274 C56 284 63 291 76 291 C84 292 88 296 90 300" fill="none" stroke="#34503f" strokeWidth={9} strokeLinejoin="round" />
              <Path d="M112 222 Q132 240 152 222" fill="none" stroke="#34503f" strokeWidth={9} strokeLinecap="round" />
              <Path d="M246 214 C278 208 288 244 270 262 C262 270 250 268 246 258" fill="none" stroke="#34503f" strokeWidth={9} strokeLinecap="round" />
            </G>
            <Path d="M80 50 C82 62 80 70 72 78 C66 82 58 84 50 88 C62 90 76 87 85 84 C96 86 108 90 122 92 C112 86 103 82 99 77 C93 70 93 62 95 50Z" fill="#7a5540" />
            <Path d="M80 50 C82 62 80 70 72 78 C66 82 58 84 50 88 C70 86 90 72 87 50Z" fill="#a87c5c" />
            <G transform="translate(87 39) scale(0.86)">
              <Path d="M-50 8 C-58 -4 -50 -18 -38 -19 C-34 -32 -16 -38 -5 -31 C6 -40 26 -36 31 -23 C45 -23 55 -8 48 5 C50 16 38 23 28 19 C16 27 -14 27 -26 19 C-38 23 -50 18 -50 8Z" fill="#82b590" />
              <Path d="M-50 8 C-58 -4 -50 -18 -38 -19 C-34 -32 -16 -38 -5 -31 C2 -37 10 -38 17 -35 C12 -22 0 -20 -8 -12 C-18 -14 -24 -4 -32 -3 C-38 -2 -40 8 -50 8Z" fill="#b9dcc0" />
              <Path d="M31 -23 C45 -23 55 -8 48 5 C50 16 38 23 28 19 C16 27 -14 27 -26 19 C-10 20 4 16 12 8 C24 8 26 -4 34 -8 C36 -14 34 -19 31 -23Z" fill="#5c8078" />
            </G>
          </G>
        </G>
      </Svg>
    </View>
  );
}
