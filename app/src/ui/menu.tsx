// iOS-style context menu: long-press something and its actions open right where the finger is, over a dimmed,
// blurred page. Call openMenu({ title, items }) from any press; <MenuHost/> (in the root layout) draws it.
// The root layout reports every touch (noteTouch), so a menu always opens at the place that was tapped.
// Hold, slide to a choice, lift: the finger that opened the menu can pick without lifting first. In an open menu a finger
// slides along the choices the same way, and dragging the menu (or the page behind it) away closes it.
import { useBackClose } from "../lib/back";
import { Glass } from "./Glass";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withSpring, ZoomIn, ZoomOut } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { holdPages } from "../../modules/kosh-display/Bounce";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { Icon, type IconName } from "./Icon";
import { T, haptic } from "./kit";
import { useEffect } from "react";
import { font, motion, radius, springs, useTheme } from "./theme";

export type MenuItem = { label: string; icon: IconName; onPress: () => void; danger?: boolean; testID?: string };
type Menu = { title?: string; sub?: string; items: MenuItem[]; at?: { x: number; y: number } };
const useMenu = create<{ m: Menu | null; set(m: Menu | null): void }>((set) => ({ m: null, set: (m) => set({ m }) }));

// Where the finger last touched the screen (window coordinates), set by the root view's onTouchStart.
let lastTouch: { x: number; y: number } | null = null;
let down = false; // a finger is on the screen now
let sliding: { x: number; y: number; on: boolean } | null = null; // the finger that opened the menu, still down
export function noteTouch(x: number, y: number, touching?: boolean) {
  lastTouch = { x, y };
  if (touching) { down = true; sliding = null; }
}
export function noteMove(x: number, y: number) {
  if (!sliding || !useMenu.getState().m) return;
  if (!sliding.on && Math.abs(x - sliding.x) + Math.abs(y - sliding.y) < 14) return;
  sliding.on = true;
  point(x, y);
}
export function noteLift(ok: boolean) {
  down = false;
  const s = sliding;
  sliding = null;
  if (s?.on) choose(ok);
}

// Where the choices are on the screen, for a finger that slides over them.
let area = { left: 0, top: 0, n: 0, scroll: 0, height: 0 };
const ROW = 46;
const useHover = create<{ i: number }>(() => ({ i: -1 }));
const rowAt = (x: number, y: number) => {
  const dy = y - area.top;
  if (x < area.left - 24 || x > area.left + WIDTH + 24 || dy < 0 || dy > area.height) return -1;
  const i = Math.floor((dy + area.scroll) / ROW);
  return i >= 0 && i < area.n ? i : -1;
};
function point(x: number, y: number) {
  const i = rowAt(x, y);
  if (i === useHover.getState().i) return;
  useHover.setState({ i });
  if (i >= 0) haptic.tap();
}
/** The finger lifted: run what it was on. Nothing under it leaves the menu open. */
function choose(ok: boolean) {
  const { i } = useHover.getState();
  const it = useMenu.getState().m?.items[i];
  useHover.setState({ i: -1 });
  if (ok && it) run(it);
}
function run(it: MenuItem) {
  closeMenu();
  haptic.light();
  setTimeout(it.onPress, 20);
}

export function openMenu(m: Menu) {
  haptic.medium();
  useHover.setState({ i: -1 });
  if (down && lastTouch) { sliding = { ...lastTouch, on: false }; holdPages(); }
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
  const dx = useSharedValue(0), dy = useSharedValue(0);
  const shift = useAnimatedStyle(() => ({ transform: [{ translateX: dx.get() }, { translateY: dy.get() }, { scale: 1 - Math.min(0.08, (Math.abs(dx.get()) + Math.abs(dy.get())) / 1200) }] }));
  useEffect(() => { dx.set(0); dy.set(0); }, [m]);
  if (!m) return null;
  // Place it beside the touch: below the finger, or above it when there is no room below; never off screen.
  const top0 = insets.top + EDGE;
  const bottom0 = win.height - insets.bottom - EDGE;
  const head = m.title ? (m.sub ? 62 : 46) : 0;
  const height = Math.min(bottom0 - top0, head + m.items.length * ROW + 12); // long menus scroll
  const fits = head + m.items.length * ROW + 12 <= height;
  const at = m.at || { x: win.width / 2, y: win.height - insets.bottom - 96 - height / 2 };
  const below = at.y + GAP + height <= bottom0;
  const top = Math.max(top0, Math.min(bottom0 - height, below ? at.y + GAP : at.y - GAP - height));
  const left = Math.max(EDGE, Math.min(win.width - EDGE - WIDTH, at.x - WIDTH / 2));
  // Grow out of the touched point.
  const origin = `${Math.max(0, Math.min(WIDTH, at.x - left))}px ${below ? 0 : height}px`;
  area = { left, top: top + head + 6, n: m.items.length, scroll: 0, height: height - head - 12 };
  const lift = (ok: boolean) => choose(ok);
  // Along the choices: they light up under the finger. Off the menu: it comes along on a rubber band, and far enough closes.
  const pan = Gesture.Pan().minDistance(8)
    .activeOffsetX(fits ? [-8, 8] : [-14, 14]).activeOffsetY(fits ? [-8, 8] : [-9999, 9999])
    .onUpdate((e) => {
      const ox = e.absoluteX < left ? e.absoluteX - left : e.absoluteX > left + WIDTH ? e.absoluteX - left - WIDTH : 0;
      const oy = e.absoluteY < top ? e.absoluteY - top : e.absoluteY > top + height ? e.absoluteY - top - height : 0;
      dx.set(ox * 0.45); dy.set(oy * 0.45);
      scheduleOnRN(point, e.absoluteX, e.absoluteY);
    })
    .onFinalize((e, ok) => {
      const flung = ok && (Math.abs(e.velocityX) > 900 || Math.abs(e.velocityY) > 900) && Math.abs(dx.get()) + Math.abs(dy.get()) > 4;
      if (ok && (Math.abs(dx.get()) + Math.abs(dy.get()) > 34 || flung)) { scheduleOnRN(closeMenu); return; }
      dx.set(withSpring(0, springs.bounce)); dy.set(withSpring(0, springs.bounce));
      scheduleOnRN(lift, ok);
    });
  const away = Gesture.Pan().minDistance(12).onStart(() => { scheduleOnRN(closeMenu); });
  return (
    <Animated.View entering={FadeIn.duration(motion.popIn)} exiting={FadeOut.duration(motion.popOut)} style={{ position: "absolute", inset: 0, zIndex: 1000 }}>
      <GestureDetector gesture={away}>
        <Pressable style={{ flex: 1 }} onPress={closeMenu} accessibilityLabel="Close menu">
          <View style={{ position: "absolute", inset: 0, backgroundColor: t.scrim }} />
        </Pressable>
      </GestureDetector>
      <View pointerEvents="box-none" style={{ position: "absolute", left, top }}>
        {/* Reference popup "grow": out of the touched point on a quick, soft spring. */}
        <Animated.View entering={ZoomIn.springify().mass(1).stiffness(springs.menuOpen.stiffness).damping(springs.menuOpen.damping).withInitialValues({ transform: [{ scale: 0.8 }] })}
          exiting={ZoomOut.duration(motion.popOut)} style={{ width: WIDTH, transformOrigin: origin }}>
          <GestureDetector gesture={pan}>
          <Animated.View style={shift}>
          <Glass live radius={radius.l} strong>
          {m.title ? (
            <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 }}>
              <T v="footnote" c="label2" lines={1} style={{ fontFamily: font.semibold }}>{m.title}</T>
              {m.sub ? <T v="caption" c="label3" lines={1}>{m.sub}</T> : null}
            </View>
          ) : null}
          <ScrollView scrollEnabled={!fits} onScroll={(e) => { area.scroll = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16} style={{ maxHeight: height - head }} contentContainerStyle={{ padding: 6 }} bounces={false} showsVerticalScrollIndicator={false}>
          {m.items.map((it, i) => (
            <MenuRow key={`${i}:${it.label}`} it={it} i={i} />
          ))}
          </ScrollView>
          </Glass>
          </Animated.View>
          </GestureDetector>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

function MenuRow({ it, i }: { it: MenuItem; i: number }) {
  const t = useTheme();
  const on = useHover((h) => h.i === i);
  return (
    <Pressable testID={it.testID} accessibilityRole="button" onPress={() => run(it)}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", height: ROW, paddingHorizontal: 14, gap: 10, borderRadius: radius.m, borderCurve: "continuous", backgroundColor: pressed || on ? (t.dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.07)") : "transparent" })}>
      <T v="callout" style={{ flex: 1, color: it.danger ? t.red : t.label, fontFamily: font.medium, fontSize: 15 }}>{it.label}</T>
      <Icon name={it.icon} size={20} color={it.danger ? t.red : t.label} />
    </Pressable>
  );
}
