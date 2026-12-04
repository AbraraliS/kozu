// Home: Today, Khata, Wallet and Notes side by side, swiped like WhatsApp or Crizo.
// react-native-tab-view (MIT, React Navigation team) runs the native pager (react-native-pager-view);
// the bottom bar follows its live position, so the pill slides under the finger while you swipe.
import { useEffect, useRef } from "react";
import { Animated, BackHandler, Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TabView, type SceneRendererProps } from "react-native-tab-view";
import Khata from "../features/tabs/khata";
import Notes from "../features/tabs/notes";
import Today from "../features/tabs/today";
import Wallet from "../features/tabs/wallet";
import { usePending } from "../lib/hooks";
import { useTabs } from "../lib/tabs";
import { Icon, type IconName } from "../ui/Icon";
import { Press, T, haptic } from "../ui/kit";
import { router } from "expo-router";
import { InTabs } from "../ui/Screen";
import { font, useTheme } from "../ui/theme";

type R = { key: string; title: string; icon: IconName };
const ROUTES: R[] = [
  { key: "today", title: "Today", icon: "today" },
  { key: "khata", title: "Khata", icon: "khata" },
  { key: "wallet", title: "Wallet", icon: "wallet" },
  { key: "notes", title: "Notes", icon: "notes" },
];
const SCENES: Record<string, () => React.JSX.Element> = { today: Today, khata: Khata, wallet: Wallet, notes: Notes };

export default function Home() {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const index = useTabs((s) => s.index);
  const go = useTabs((s) => s.go);
  const last = useRef(index);

  useEffect(() => {
    if (last.current !== index) haptic.tap(); // one tick per page change, tap or swipe
    last.current = index;
    // Back on another page returns to Today before leaving the app.
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (useTabs.getState().index === 0) return false;
      go(0);
      return true;
    });
    return () => sub.remove();
  }, [index]);

  return (
    <InTabs.Provider value>
      <TabView
        navigationState={{ index, routes: ROUTES }}
        onIndexChange={go}
        renderScene={({ route }) => {
          const S = SCENES[route.key];
          return <S />;
        }}
        renderTabBar={(p) => <TabBar {...p} index={index} onPick={go} />}
        tabBarPosition="bottom"
        initialLayout={{ width }}
        lazy
        lazyPreloadDistance={1}
        overScrollMode="never"
        style={{ backgroundColor: t.bg }}
      />
    </InTabs.Provider>
  );
}

/** iOS 26 style: the tabs float in a rounded pill, and Ask (your AI) sits beside it as its own round
 *  button, one tap away from every tab. Long-press Ask to speak the question. */
function TabBar({ position, index, onPick }: SceneRendererProps & { index: number; onPick: (i: number) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const pending = usePending();
  const side = 14, gap = 10, ask = 60, inner = 4;
  const pillW = width - side * 2 - gap - ask;
  const itemW = (pillW - inner * 2) / ROUTES.length;
  const x = position.interpolate({ inputRange: ROUTES.map((_, i) => i), outputRange: ROUTES.map((_, i) => inner + i * itemW) });
  const shadow = t.dark ? "0 6px 24px rgba(0,0,0,0.6)" : "0 6px 24px rgba(0,0,0,0.10)";
  return (
    <View style={{ backgroundColor: t.bg, paddingTop: 6, paddingBottom: insets.bottom + 8, paddingHorizontal: side, flexDirection: "row", alignItems: "center", gap }}>
      <View style={{ width: pillW, height: ask, borderRadius: ask / 2, backgroundColor: t.dark ? "#1C1C1E" : "#FFFFFF", flexDirection: "row", paddingHorizontal: inner, boxShadow: shadow }}>
        <Animated.View pointerEvents="none" style={{ position: "absolute", top: inner, left: 0, width: itemW, height: ask - inner * 2, borderRadius: (ask - inner * 2) / 2, backgroundColor: t.accentSoft, transform: [{ translateX: x }] }} />
        {ROUTES.map((r, i) => {
          const on = index === i;
          return (
            <Pressable key={r.key} testID={`tab-${r.key}`} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={r.title}
              onPress={() => onPick(i)} style={{ width: itemW, alignItems: "center", justifyContent: "center", gap: 1 }}>
              <View>
                <Icon name={r.icon} size={23} color={on ? t.accent : t.label2} weight={on ? "fill" : "regular"} />
                {r.key === "today" && pending.length ? (
                  <View style={{ position: "absolute", top: -4, right: -10, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: t.red, alignItems: "center", justifyContent: "center" }}>
                    <T style={{ color: "#fff", fontFamily: font.semibold, fontSize: 11 }}>{pending.length > 99 ? "99+" : String(pending.length)}</T>
                  </View>
                ) : null}
              </View>
              <T style={{ fontFamily: on ? font.semibold : font.medium, fontSize: 11, color: on ? t.accent : t.label2 }}>{r.title}</T>
            </Pressable>
          );
        })}
      </View>
      <Press testID="tab-ask" accessibilityLabel="Ask Kosh" scaleTo={0.92}
        onPress={() => { haptic.tap(); router.push("/ask"); }}
        style={{ width: ask, height: ask, borderRadius: ask / 2, backgroundColor: t.dark ? "#1C1C1E" : "#FFFFFF", alignItems: "center", justifyContent: "center", boxShadow: shadow }}>
        <Icon name="ask" size={26} color={t.accent} weight="fill" />
      </Press>
    </View>
  );
}
