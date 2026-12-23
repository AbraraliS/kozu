// Popups (the calendar, settle up, a new category) drawn at the root of the app instead of in a window of their own,
// so in the Glass look they can blur the real screen behind them. Tap outside, swipe it away or press Back to close.
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withSpring, ZoomIn } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { create } from "zustand";
import { useBackClose } from "../lib/back";
import { Glass } from "./Glass";
import { motion, radius, space, springs, useTheme } from "./theme";

type Item = { id: string; top?: boolean; onClose: () => void; onSwipe: () => void; node: ReactNode };
const useOver = create<{ list: Item[] }>(() => ({ list: [] }));

/** `top`: near the top of the screen, clear of the keyboard. Otherwise centred. `onSwipe`: swiped away, when that is more than onClose does. */
export function Overlay({ visible = true, onClose, onSwipe, top, children, style, testID }: { visible?: boolean; onClose: () => void; onSwipe?: () => void; top?: boolean; children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const id = useId();
  useBackClose(visible, onClose);
  // Before paint, so what is typed in a popup never lags behind the finger.
  useLayoutEffect(() => {
    useOver.setState((s) => {
      const rest = s.list.filter((x) => x.id !== id);
      if (!visible) return rest.length === s.list.length ? s : { list: rest };
      const item = { id, top, onClose, onSwipe: onSwipe || onClose, node: <View testID={testID} style={[{ padding: space.l, gap: space.m }, style]}>{children}</View> };
      const at = s.list.findIndex((x) => x.id === id);
      return { list: at < 0 ? [...rest, item] : s.list.map((x) => (x.id === id ? item : x)) };
    });
  });
  useLayoutEffect(() => () => useOver.setState((s) => ({ list: s.list.filter((x) => x.id !== id) })), []);
  return null;
}

export function OverlayHost() {
  const list = useOver((s) => s.list);
  return list.map((x) => <Popup key={x.id} x={x} />);
}

/** Follows the finger up or down; far or fast enough and it is gone, otherwise it bounces back. */
function Popup({ x }: { x: Item }) {
  const t = useTheme();
  const y = useSharedValue(0);
  const swiped = useRef(x.onSwipe);
  swiped.current = x.onSwipe;
  const gone = () => swiped.current();
  const pan = Gesture.Pan().activeOffsetY([-14, 14]).failOffsetX([-18, 18])
    .onUpdate((e) => { y.set(e.translationY); })
    .onEnd((e) => {
      const far = Math.abs(e.translationY) > 110 || (Math.abs(e.velocityY) > 800 && e.velocityY * e.translationY > 0);
      if (far) { y.set(withSpring(Math.sign(e.translationY) * 700, { mass: 1, stiffness: 180, damping: 27, velocity: e.velocityY })); scheduleOnRN(gone); }
      else y.set(withSpring(0, springs.bounce));
    });
  const card = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }, { scale: 1 - Math.min(0.06, Math.abs(y.get()) / 3000) }] }));
  const dim = useAnimatedStyle(() => ({ opacity: 1 - Math.min(0.7, Math.abs(y.get()) / 500) }));
  return (
    <Animated.View entering={FadeIn.duration(motion.popIn)} exiting={FadeOut.duration(motion.popOut)} style={{ position: "absolute", inset: 0, zIndex: 900 }}>
      <Animated.View style={[{ position: "absolute", inset: 0, backgroundColor: t.scrim }, dim]} />
      <GestureDetector gesture={pan}>
        <View style={{ flex: 1 }} collapsable={false}>
          <Pressable onPress={x.onClose} accessibilityLabel="Close" style={{ position: "absolute", inset: 0 }} />
          <View pointerEvents="box-none" style={{ flex: 1, alignItems: "center", justifyContent: x.top ? "flex-start" : "center", padding: space.l, paddingTop: x.top ? "18%" : space.l }}>
            <Animated.View entering={ZoomIn.springify().mass(1).stiffness(springs.menuOpen.stiffness).damping(springs.menuOpen.damping).withInitialValues({ transform: [{ scale: 0.9 }] })} style={{ width: "100%", maxWidth: 400 }}>
              <Animated.View style={card}>
                <Glass live strong radius={radius.xl}>
                  <View pointerEvents="none" style={{ position: "absolute", top: 7, alignSelf: "center", width: 36, height: 4, borderRadius: 2, backgroundColor: t.label3, opacity: 0.5 }} />
                  {x.node}
                </Glass>
              </Animated.View>
            </Animated.View>
          </View>
        </View>
      </GestureDetector>
    </Animated.View>
  );
}
