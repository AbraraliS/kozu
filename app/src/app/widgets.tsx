// Home-screen widgets: each one drawn as it will look, what it does, and a button to add it.
import { ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { pinWidget, type WidgetKind } from "../../modules/kosh-widget";
import { WidgetPreview } from "../../modules/kosh-widget/Preview";
import { useLook } from "../lib/appearance";
import { away } from "../lib/vault";
import { Button, T, haptic } from "../ui/kit";
import { Page } from "../ui/Page";
import { NavHeader } from "../ui/Screen";
import { radius, space, useTheme } from "../ui/theme";

/** Name, what it does, and its size in home-screen cells. */
const LIST: [WidgetKind, string, string, number, number][] = [
  ["home", "Everything", "Today, Kozu AI and four ways to add", 4, 2],
  ["bar", "Add", "Speak, write, scan or note", 4, 1],
  ["day", "Diary", "Tap to write today, or speak it", 4, 1],
  ["ask", "Kozu AI", "Ask by typing or speaking", 4, 1],
  ["places", "Open", "Straight to Khata, Wallet, Notes or Invest", 4, 1],
  ["square", "Add, square", "The same four in a square", 2, 2],
  ["date", "Date", "Today's date. Tap to write your day", 2, 2],
  ["voice", "Speak", "One tap and say an entry", 1, 1],
];

export default function Widgets() {
  const t = useTheme();
  const glass = useLook((s) => s.glass);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cell = (Math.min(width, 560) - space.l * 4) / 4;
  return (
    <Page testID="widgets" style={{ paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space.l }}><NavHeader title="Widgets" /></View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 32, gap: space.l, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <T v="footnote" c="label2">Buttons and the date only. Your money never shows on the home screen.</T>
        {LIST.map(([kind, name, what, w, h]) => (
          <View key={kind} style={{ borderRadius: radius.card, borderCurve: "continuous", backgroundColor: t.surface, overflow: "hidden" }}>
            {/* A stand-in for the wallpaper, so a clear widget can be seen. */}
            <View accessibilityLabel={`${name} widget`} style={{ alignItems: "center", paddingVertical: space.l, backgroundColor: glass ? "#3F5B73" : t.dark ? "#33363D" : "#CFD6DD" }}>
              <WidgetPreview key={`${kind}-${glass}-${t.dark}`} kind={kind} pointerEvents="none" style={{ width: cell * w, height: h === 2 ? 172 : w === 1 ? cell : 80 }} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.m, padding: space.l }}>
              <View style={{ flex: 1 }}>
                <T v="headline">{name}</T>
                <T v="footnote" c="label2">{what}</T>
              </View>
              <Button testID={`add-${kind}`} title="Add" small onPress={() => { haptic.light(); away(async () => pinWidget(kind)).catch(() => {}); }} />
            </View>
          </View>
        ))}
      </ScrollView>
    </Page>
  );
}
