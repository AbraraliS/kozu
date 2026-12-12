// iOS-style context menu: long-press something and its actions open right where the finger is, over a dimmed,
// blurred page. Call openMenu({ title, items }) from any press; <MenuHost/> (in the root layout) draws it.
// The root layout reports every touch (noteTouch), so a menu always opens at the place that was tapped.
import { useBackClose } from "../lib/back";
import { BlurView } from "expo-blur";
import { Glass } from "./Glass";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, FadeOut, ZoomIn, ZoomOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { Icon, type IconName } from "./Icon";
import { T, haptic } from "./kit";
import { font, radius, springs, useTheme } from "./theme";

export type MenuItem = { label: string; icon: IconName; onPress: () => void; danger?: boolean; testID?: string };
type Menu = { title?: string; sub?: string; items: MenuItem[]; at?: { x: number; y: number } };
const useMenu = create<{ m: Menu | null; set(m: Menu | null): void }>((set) => ({ m: null, set: (m) => set({ m }) }));

// Where the finger last touched the screen (window coordinates), set by the root view's onTouchStart.
let lastTouch: { x: number; y: number } | null = null;
export function noteTouch(x: number, y: number) {
  lastTouch = { x, y };
}

export function openMenu(m: Menu) {
  haptic.medium();
  useMenu.getState().set({ ...m, at: m.at || lastTouch || undefined });
}
export const closeMenu = () => useMenu.getState().set(null);

const WIDTH = 280;
const GAP = 10; // between the finger and the menu
const EDGE = 12; // from the screen edges

export function MenuHost() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const m = useMenu((s) => s.m);
  useBackClose(!!m, closeMenu);
  if (!m) return null;
  // Place it beside the touch: below the finger, or above it when there is no room below; never off screen.
  const top0 = insets.top + EDGE;
  const bottom0 = win.height - insets.bottom - EDGE;
  const head = m.title ? (m.sub ? 62 : 46) : 0;
  const height = Math.min(bottom0 - top0, head + m.items.length * 46 + 12); // long menus scroll
  const at = m.at || { x: win.width / 2, y: win.height - insets.bottom - 96 - height / 2 };
  const below = at.y + GAP + height <= bottom0;
  const top = Math.max(top0, Math.min(bottom0 - height, below ? at.y + GAP : at.y - GAP - height));
  const left = Math.max(EDGE, Math.min(win.width - EDGE - WIDTH, at.x - WIDTH / 2));
  // Grow out of the touched point.
  const origin = `${Math.max(0, Math.min(WIDTH, at.x - left))}px ${below ? 0 : height}px`;
  return (
    <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={{ position: "absolute", inset: 0, zIndex: 1000 }}>
      <Pressable style={{ flex: 1 }} onPress={closeMenu} accessibilityLabel="Close menu">
        <BlurView intensity={30} tint={t.dark ? "dark" : "light"} experimentalBlurMethod="dimezisBlurView" style={{ position: "absolute", inset: 0 }} />
        <View style={{ position: "absolute", inset: 0, backgroundColor: t.dark ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.18)" }} />
      </Pressable>
      <View pointerEvents="box-none" style={{ position: "absolute", left, top }}>
        {/* Reference popup "grow": out of the touched point on a soft spring (period 0.94 s, ζ 0.82). */}
        <Animated.View entering={ZoomIn.springify().mass(1).stiffness(springs.menuOpen.stiffness).damping(springs.menuOpen.damping).withInitialValues({ transform: [{ scale: 0.55 }] })}
          exiting={ZoomOut.duration(120)} style={{ width: WIDTH, transformOrigin: origin }}>
          <Glass radius={radius.l} strong>
          {m.title ? (
            <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 }}>
              <T v="footnote" c="label2" lines={1} style={{ fontFamily: font.semibold }}>{m.title}</T>
              {m.sub ? <T v="caption" c="label3" lines={1}>{m.sub}</T> : null}
            </View>
          ) : null}
          <ScrollView style={{ maxHeight: height - head }} contentContainerStyle={{ padding: 6 }} bounces={false} showsVerticalScrollIndicator={false}>
          {m.items.map((it, i) => (
            <Pressable key={`${i}:${it.label}`} testID={it.testID} onPress={() => { closeMenu(); haptic.tap(); setTimeout(it.onPress, 60); }}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", height: 46, paddingHorizontal: 14, gap: 10, borderRadius: radius.m, borderCurve: "continuous", backgroundColor: pressed ? t.fill2 : "transparent" })}>
              <T v="callout" style={{ flex: 1, color: it.danger ? t.red : t.label, fontFamily: font.medium, fontSize: 15 }}>{it.label}</T>
              <Icon name={it.icon} size={20} color={it.danger ? t.red : t.label} />
            </Pressable>
          ))}
          </ScrollView>
          </Glass>
        </Animated.View>
      </View>
    </Animated.View>
  );
}
