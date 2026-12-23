// One quiet toast at a time, above the tab bar. Optional action (Undo).
// Info leaves after 2.5 s, errors and Undo after 5 s (lib/toastRules); swipe it away sooner. A plain note never
// pushes away an Undo or an error: it waits its turn, and the same text twice just stays a little longer.
import { Pressable, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeOut, ZoomIn, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { create } from "zustand";
import { decideToast, toastMs } from "../lib/toastRules";
import { Icon } from "./Icon";
import { T } from "./kit";
import { Glass } from "./Glass";
import { springs, useTheme } from "./theme";

type Toast = { id: number; text: string; action?: { label: string; run: () => void }; error?: boolean; ms?: number };
type Opts = { action?: Toast["action"]; error?: boolean; ms?: number };
const useToast = create<{ t: Toast | null }>(() => ({ t: null }));
let timer: ReturnType<typeof setTimeout> | undefined;
let waiting: Toast | null = null;
let seq = 0;

function show(t: Toast) {
  clearTimeout(timer);
  useToast.setState({ t });
  timer = setTimeout(hideToast, toastMs(t, t.ms));
}

/** Close the toast now; the one waiting (if any) shows next. */
export function hideToast() {
  clearTimeout(timer);
  const next = waiting;
  waiting = null;
  if (next) show(next);
  else useToast.setState({ t: null });
}

export function toast(text: string, opts: Opts = {}) {
  const next: Toast = { id: ++seq, text, action: opts.action, error: opts.error, ms: opts.ms };
  const cur = useToast.getState().t;
  const what = decideToast(cur, next);
  if (what === "refresh" && cur) return show({ ...cur, action: next.action || cur.action });
  if (what === "queue") { waiting = next; return; }
  waiting = null;
  show(next);
}

export function ToastHost() {
  const t = useToast((s) => s.t);
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const pan = Gesture.Pan()
    .onUpdate((e) => { x.set(e.translationX); y.set(Math.max(0, e.translationY)); })
    .onEnd((e) => {
      if (Math.abs(e.translationX) > 70 || e.translationY > 28 || Math.abs(e.velocityX) > 800 || e.velocityY > 600) scheduleOnRN(hideToast);
      else { x.set(withSpring(0, { duration: 300, dampingRatio: 0.85 })); y.set(withSpring(0, { duration: 300, dampingRatio: 0.85 })); }
    })
    .onFinalize(() => { x.set(0); y.set(0); });
  const drag = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }], opacity: 1 - Math.min(0.6, Math.abs(x.get()) / 200) }));
  if (!t) return null;
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: insets.bottom + 96, alignItems: "center" }}>
      <GestureDetector gesture={pan}>
        {/* Reference toast: glass, 22 corners; arrives from 0.8 scale on the press spring, leaves softly. */}
        <Animated.View key={t.id} entering={ZoomIn.springify().mass(1).stiffness(springs.press.stiffness).damping(springs.press.damping).withInitialValues({ transform: [{ scale: 0.8 }] })}
          exiting={FadeOut.duration(150)} accessibilityLiveRegion="polite" accessibilityRole="alert" style={[{ maxWidth: "90%" }, drag]}>
          <Glass live radius={22} strong style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 16, paddingRight: t.action ? 8 : 18, minHeight: 48, paddingVertical: 6 }}>
            <Icon name={t.error ? "warn" : "checkCircle"} size={18} color={t.error ? th.red : th.green} />
            <T v="sub" style={{ color: th.label, flexShrink: 1, fontFamily: undefined }} lines={2}>{t.text}</T>
            {t.action ? (
              <Pressable onPress={() => { const run = t.action!.run; hideToast(); run(); }} hitSlop={8} style={({ pressed }) => ({ paddingHorizontal: 14, height: 32, justifyContent: "center", borderRadius: 16, backgroundColor: pressed ? th.fill2 : th.fill, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
                <T v="label" style={{ color: th.accent }}>{t.action.label}</T>
              </Pressable>
            ) : null}
          </Glass>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
