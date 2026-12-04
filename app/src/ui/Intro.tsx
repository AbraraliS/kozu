// The opening moment: the native splash hands over to the same mark, which settles with a small turn and a
// glint, then the whole layer fades into the app. About 0.6 s, once per launch; reduced motion just fades.
import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { scheduleOnRN } from "react-native-worklets";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";
import { Logo } from "./Logo";
import { useTheme } from "./theme";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export function Intro({ ready }: { ready: boolean }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [gone, setGone] = useState(false);
  const scale = useSharedValue(reduced ? 1 : 0.94);
  const turn = useSharedValue(reduced ? 0 : -8);
  const glint = useSharedValue(0);
  const fade = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    scale.value = withTiming(1, { duration: 420, easing: EASE_OUT });
    turn.value = withTiming(0, { duration: 420, easing: EASE_OUT });
    glint.value = withDelay(160, withSequence(withTiming(1, { duration: 220 }), withTiming(0, { duration: 260 })));
  }, []);
  useEffect(() => {
    if (!ready) return;
    fade.value = withDelay(reduced ? 0 : 380, withTiming(0, { duration: 240, easing: EASE_OUT }, (done) => { if (done) scheduleOnRN(setGone, true); }));
  }, [ready]);
  const layer = useAnimatedStyle(() => ({ opacity: fade.value }));
  const mark = useAnimatedStyle(() => ({ transform: [{ scale: scale.value * (1 + (1 - fade.value) * 0.06) }, { rotate: `${turn.value}deg` }] }));
  const shine = useAnimatedStyle(() => ({ opacity: glint.value * 0.55 }));
  if (gone) return null;
  return (
    <Animated.View pointerEvents={ready ? "none" : "auto"} style={[StyleSheet.absoluteFill, { backgroundColor: t.bg, alignItems: "center", justifyContent: "center", zIndex: 100 }, layer]}>
      <Animated.View style={mark}>
        <Logo size={96} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 26, backgroundColor: "#fff" }, shine]} />
      </Animated.View>
    </Animated.View>
  );
}
