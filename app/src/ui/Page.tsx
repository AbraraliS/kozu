// The backdrop of every screen: the page colour with two very soft pools of light, so glass has something to show.
// Drawn as one view's background (no extra layers), still, and the same everywhere.
import { View, type ViewProps } from "react-native";
import { useTheme } from "./theme";

export function Page({ style, ...rest }: ViewProps) {
  const t = useTheme();
  return <View {...rest} style={[{ flex: 1, backgroundColor: t.bg, experimental_backgroundImage: t.ambient }, style]} />;
}
