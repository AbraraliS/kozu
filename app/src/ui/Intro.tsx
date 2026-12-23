// The opening moment: the native splash hands over to the same mark, whose two halves come together and catch the
// light, then the layer fades into the app. About 0.7 s, once per launch; reduced motion just fades.
import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { scheduleOnRN } from "react-native-worklets";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { Logo } from "./Logo";
import { useTheme } from "./theme";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export function Intro({ ready }: { ready: boolean }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [gone, setGone] = useState(false);
  const fade = useSharedValue(1);
  useEffect(() => {
    if (!ready) return;
    // The halves meet at about 0.4 s; the layer leaves right after, the mark growing a little as it goes.
    fade.value = withDelay(reduced ? 0 : 460, withTiming(0, { duration: 260, easing: EASE_OUT }, (done) => { if (done) scheduleOnRN(setGone, true); }));
  }, [ready]);
  const layer = useAnimatedStyle(() => ({ opacity: fade.value }));
  const mark = useAnimatedStyle(() => ({ transform: [{ scale: 1 + (1 - fade.value) * 0.18 }] }));
  if (gone) return null;
  return (
    <Animated.View pointerEvents={ready ? "none" : "auto"} style={[StyleSheet.absoluteFill, { backgroundColor: t.bg, alignItems: "center", justifyContent: "center", zIndex: 100 }, layer]}>
      <Animated.View style={mark}>
        <Logo size={120} animate />
      </Animated.View>
    </Animated.View>
  );
}
