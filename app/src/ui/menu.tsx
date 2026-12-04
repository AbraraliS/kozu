// iOS-style context menu: long-press something and its actions rise over a dimmed, blurred page.
// Call openMenu({ title, items }) from any onLongPress; <MenuHost/> (in the root layout) draws it.
import { BlurView } from "expo-blur";
import { Pressable, View } from "react-native";
import Animated, { Easing, FadeIn, FadeOut, ZoomIn, ZoomOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { Icon, type IconName } from "./Icon";
import { T, haptic } from "./kit";
import { font, radius, useTheme } from "./theme";

export type MenuItem = { label: string; icon: IconName; onPress: () => void; danger?: boolean; testID?: string };
type Menu = { title?: string; sub?: string; items: MenuItem[] };
const useMenu = create<{ m: Menu | null; set(m: Menu | null): void }>((set) => ({ m: null, set: (m) => set({ m }) }));

export function openMenu(m: Menu) {
  haptic.medium();
  useMenu.getState().set(m);
}
export const closeMenu = () => useMenu.getState().set(null);

const EASE = Easing.bezier(0.23, 1, 0.32, 1);

export function MenuHost() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const m = useMenu((s) => s.m);
  if (!m) return null;
  return (
    <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={{ position: "absolute", inset: 0, zIndex: 1000 }}>
      <Pressable style={{ flex: 1 }} onPress={closeMenu} accessibilityLabel="Close menu">
        <BlurView intensity={30} tint={t.dark ? "dark" : "light"} experimentalBlurMethod="dimezisBlurView" style={{ position: "absolute", inset: 0 }} />
        <View style={{ position: "absolute", inset: 0, backgroundColor: t.dark ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.18)" }} />
      </Pressable>
      <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: insets.bottom + 96, alignItems: "center" }}>
        <Animated.View entering={ZoomIn.duration(220).easing(EASE).withInitialValues({ transform: [{ scale: 0.92 }] })} exiting={ZoomOut.duration(120)}
          style={{ width: 280, borderRadius: radius.l + 4, backgroundColor: t.dark ? "#2C2C2E" : "#FFFFFF", overflow: "hidden", boxShadow: "0 18px 50px rgba(0,0,0,0.28)" }}>
          {m.title ? (
            <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, borderBottomWidth: 0.5, borderColor: t.sep }}>
              <T v="footnote" c="label2" lines={1} style={{ fontFamily: font.semibold }}>{m.title}</T>
              {m.sub ? <T v="caption" c="label3" lines={1}>{m.sub}</T> : null}
            </View>
          ) : null}
          {m.items.map((it, i) => (
            <Pressable key={it.label} testID={it.testID} onPress={() => { closeMenu(); haptic.tap(); setTimeout(it.onPress, 60); }}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", height: 48, paddingHorizontal: 16, gap: 12, backgroundColor: pressed ? t.fill : "transparent", borderBottomWidth: i === m.items.length - 1 ? 0 : 0.5, borderColor: t.sep })}>
              <T v="callout" style={{ flex: 1, color: it.danger ? t.red : t.label }}>{it.label}</T>
              <Icon name={it.icon} size={20} color={it.danger ? t.red : t.label} />
            </Pressable>
          ))}
        </Animated.View>
      </View>
    </Animated.View>
  );
}
