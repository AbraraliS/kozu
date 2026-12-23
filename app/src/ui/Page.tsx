// The backdrop of every screen: one flat colour and, in Glass, fine lines like ripples on water, so clear glass has
// something to show and to bend. The lines are one still picture shared by all screens (scripts/backdrop.mjs).
import { Image } from "expo-image";
import { View, type ViewProps } from "react-native";
import { useLook } from "../lib/appearance";
import { useTheme } from "./theme";

const LINES = { water: require("../../assets/backdrop-water.png"), waves: require("../../assets/backdrop-waves.png") };

export function Backdrop() {
  const t = useTheme();
  const kind = useLook((s) => s.backdrop);
  if (!t.glass || kind === "plain") return null;
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: "absolute", inset: 0, opacity: t.dark ? 0.13 : 0.15 }}>
      <Image source={LINES[kind]} tintColor={t.dark ? "#C9D6F2" : "#3A4A72"} contentFit="cover" cachePolicy="memory" style={{ flex: 1 }} />
    </View>
  );
}

export function Page({ style, children, ...rest }: ViewProps) {
  const t = useTheme();
  return <View {...rest} style={[{ flex: 1, backgroundColor: t.bg }, style]}><Backdrop />{children}</View>;
}
