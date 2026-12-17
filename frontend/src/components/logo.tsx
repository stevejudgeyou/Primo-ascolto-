// Logo di Radura (scelto da Stefano, dicembre 2026): un germoglio nel cerchio chiaro della radura.
// Lo stesso disegno è nell'icona dell'app (assets/images/icon.png, generata da docs/logo/radura-logo.svg).
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

export const LOGO_DARK = "#4b5d50";

export function LogoMark({ size, testID }: { size: number; testID?: string }) {
  return (
    <View style={{ width: size, height: size }} testID={testID} accessibilityRole="image" accessibilityLabel="Radura">
      <Svg width={size} height={size} viewBox="0 0 170 170">
        <Circle cx={85} cy={85} r={80} fill={LOGO_DARK} />
        <Circle cx={85} cy={92} r={46} fill="#f9f8f6" />
        <Path d="M85 133 L85 104" stroke="#7a6a55" strokeWidth={5} strokeLinecap="round" />
        <Path d="M85 108 C74 104 66 94 68 84 C78 84 86 94 85 108Z" fill="#8fae98" />
        <Path d="M85 102 C96 96 104 86 102 76 C92 78 84 88 85 102Z" fill="#5f8a6e" />
        <Path d="M58 136 L112 136" stroke="#c5d6c9" strokeWidth={3} strokeLinecap="round" />
      </Svg>
    </View>
  );
}
