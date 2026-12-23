// Popups (the calendar, settle up, a new category) drawn at the root of the app instead of in a window of their own,
// so in the Glass look they can blur the real screen behind them. Tap outside or press Back to close.
import { useId, useLayoutEffect, type ReactNode } from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { FadeIn, FadeOut, ZoomIn } from "react-native-reanimated";
import { create } from "zustand";
import { useBackClose } from "../lib/back";
import { Glass } from "./Glass";
import { motion, radius, space, springs, useTheme } from "./theme";

type Item = { id: string; top?: boolean; onClose: () => void; node: ReactNode };
const useOver = create<{ list: Item[] }>(() => ({ list: [] }));

/** `top`: near the top of the screen, clear of the keyboard. Otherwise centred. */
export function Overlay({ visible = true, onClose, top, children, style, testID }: { visible?: boolean; onClose: () => void; top?: boolean; children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const id = useId();
  useBackClose(visible, onClose);
  // Before paint, so what is typed in a popup never lags behind the finger.
  useLayoutEffect(() => {
    useOver.setState((s) => {
      const rest = s.list.filter((x) => x.id !== id);
      if (!visible) return rest.length === s.list.length ? s : { list: rest };
      const item = { id, top, onClose, node: <View testID={testID} style={[{ padding: space.l, gap: space.m }, style]}>{children}</View> };
      const at = s.list.findIndex((x) => x.id === id);
      return { list: at < 0 ? [...rest, item] : s.list.map((x) => (x.id === id ? item : x)) };
    });
  });
  useLayoutEffect(() => () => useOver.setState((s) => ({ list: s.list.filter((x) => x.id !== id) })), []);
  return null;
}

export function OverlayHost() {
  const t = useTheme();
  const list = useOver((s) => s.list);
  return list.map((x) => (
    <Animated.View key={x.id} entering={FadeIn.duration(motion.popIn)} exiting={FadeOut.duration(motion.popOut)} style={{ position: "absolute", inset: 0, zIndex: 900 }}>
      <Pressable onPress={x.onClose} accessibilityLabel="Close" style={{ position: "absolute", inset: 0, backgroundColor: t.scrim }} />
      <View pointerEvents="box-none" style={{ flex: 1, alignItems: "center", justifyContent: x.top ? "flex-start" : "center", padding: space.l, paddingTop: x.top ? "18%" : space.l }}>
        <Animated.View entering={t.glass ? ZoomIn.springify().mass(1).stiffness(springs.menuOpen.stiffness).damping(springs.menuOpen.damping).withInitialValues({ transform: [{ scale: 0.88 }] }) : undefined} style={{ width: "100%", maxWidth: 400 }}>
          <Glass live strong radius={radius.xl} wave={[1, 200, 0]}>{x.node}</Glass>
        </Animated.View>
      </View>
    </Animated.View>
  ));
}
