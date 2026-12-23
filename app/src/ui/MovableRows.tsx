// Hold and move for a vertical list (Khata places): hold a row for a moment, then drag it up or down.
// The pager waits while a row is held (useTabs.hold), so moving never turns into a tab swipe; a quick
// sideways swipe without the hold still changes tabs, and a tap still opens the row.
import { useRef, type ReactNode } from "react";
import { View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { slotFromDrag } from "../lib/order";
import { useTabs } from "../lib/tabs";
import { haptic } from "./kit";
import { useTheme } from "./theme";

export function MovableRows<T extends { id: string }>({ items, onMove, render }: {
  items: T[]; onMove: (fromId: string, toId: string) => void; render: (item: T, index: number) => ReactNode;
}) {
  const heights = useRef<Record<string, number>>({});
  const drop = (index: number, dy: number) => {
    const from = items[index];
    const h = heights.current[from.id] || 60;
    const to = slotFromDrag(index, dy, h, items.length);
    if (to !== index) { haptic.light(); onMove(from.id, items[to].id); }
  };
  return (
    <View>
      {items.map((item, i) => (
        <MovableRow key={item.id} onHeight={(h) => { heights.current[item.id] = h; }} onDrop={(dy) => drop(i, dy)}>
          {render(item, i)}
        </MovableRow>
      ))}
    </View>
  );
}

function MovableRow({ children, onDrop, onHeight }: { children: ReactNode; onDrop: (dy: number) => void; onHeight: (h: number) => void }) {
  const t = useTheme();
  const solid = t.solid;
  const y = useSharedValue(0);
  const on = useSharedValue(false);
  const hold = (h: boolean) => {
    useTabs.getState().setHold(h);
    if (h) haptic.medium();
  };
  const pan = Gesture.Pan().activateAfterLongPress(400)
    .onStart(() => { on.set(true); scheduleOnRN(hold, true); })
    .onUpdate((e) => { y.set(e.translationY); })
    .onEnd((e) => { scheduleOnRN(onDrop, e.translationY); })
    .onFinalize(() => { on.set(false); y.set(0); scheduleOnRN(hold, false); });
  const style = useAnimatedStyle(() => ({
    zIndex: on.get() ? 10 : 0,
    backgroundColor: on.get() ? solid : "rgba(0,0,0,0)",
    transform: [{ translateY: y.get() }, { scale: on.get() ? 1.02 : 1 }],
    boxShadow: on.get() ? "0 10px 24px rgba(0,0,0,0.18)" : "0 0 0 rgba(0,0,0,0)",
  }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View onLayout={(e) => onHeight(e.nativeEvent.layout.height)} style={style}>{children}</Animated.View>
    </GestureDetector>
  );
}
