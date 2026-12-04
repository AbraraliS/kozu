// The Kosh mark: a gold tile with a K that holds a coin (kosh = treasury).
// `animate` draws it once (stem, arms, coin drop, shine); `loading` keeps the coin breathing and the
// shine passing, and doubles as the app's spinner. Reduced motion shows the finished mark.
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, ClipPath, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const STEM = 48; // M34 26 V74
const ARMS = 69; // M64 24 L42 50 L64 76
const INK = "#1A1407";

export const LOGO_GOLD = ["#F6DFA0", "#C9972F", "#8A6114"] as const;

export function Logo({ size = 72, animate = false, loading = false, shadow = true }: { size?: number; animate?: boolean; loading?: boolean; shadow?: boolean }) {
  const reduced = useReducedMotion();
  const play = (animate || loading) && !reduced;
  const stem = useSharedValue(play ? STEM : 0);
  const arms = useSharedValue(play ? ARMS : 0);
  const coin = useSharedValue(play ? 0 : 7);
  const shine = useSharedValue(-60);
  const tile = useSharedValue(play ? 0 : 1);

  useEffect(() => {
    if (!play) return;
    const rm = ReduceMotion.System;
    tile.set(withTiming(1, { duration: 260, easing: EASE_OUT, reduceMotion: rm }));
    stem.set(withDelay(80, withTiming(0, { duration: 320, easing: EASE_OUT, reduceMotion: rm })));
    arms.set(withDelay(240, withTiming(0, { duration: 380, easing: EASE_OUT, reduceMotion: rm })));
    const drop = withDelay(520, withSpring(7, { duration: 420, dampingRatio: 0.55, reduceMotion: rm }));
    coin.set(loading
      ? withSequence(drop, withRepeat(withSequence(withTiming(5.2, { duration: 520, easing: EASE_OUT }), withTiming(7, { duration: 520, easing: EASE_OUT })), -1))
      : drop);
    const pass = withTiming(160, { duration: 900, easing: Easing.bezier(0.77, 0, 0.175, 1), reduceMotion: rm });
    shine.set(loading
      ? withDelay(700, withRepeat(withSequence(withTiming(-60, { duration: 0 }), pass, withTiming(160, { duration: 500 })), -1))
      : withDelay(700, pass));
  }, [play, loading]);

  const stemProps = useAnimatedProps(() => ({ strokeDashoffset: stem.get() }));
  const armProps = useAnimatedProps(() => ({ strokeDashoffset: arms.get() }));
  const coinProps = useAnimatedProps(() => ({ r: coin.get() }));
  const shineProps = useAnimatedProps(() => ({ x: shine.get() }));
  const tileStyle = useAnimatedStyle(() => ({ opacity: tile.get(), transform: [{ scale: 0.92 + tile.get() * 0.08 }] }));
  const id = `k${size}`;

  return (
    <Animated.View style={[{ width: size, height: size, borderRadius: size * 0.28 }, shadow ? { boxShadow: `0 ${Math.round(size * 0.06)}px ${Math.round(size * 0.18)}px rgba(0,0,0,0.18)` } : null, tileStyle]}
      accessibilityRole={loading ? "progressbar" : "image"} accessibilityLabel={loading ? "Loading" : "Kosh"}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={LOGO_GOLD[0]} />
            <Stop offset="0.55" stopColor={LOGO_GOLD[1]} />
            <Stop offset="1" stopColor={LOGO_GOLD[2]} />
          </LinearGradient>
          <LinearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
            <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.55" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </LinearGradient>
          <ClipPath id={`${id}c`}><Rect width="100" height="100" rx="28" /></ClipPath>
        </Defs>
        <Rect width="100" height="100" rx="28" fill={`url(#${id}g)`} />
        <AnimatedRect animatedProps={shineProps} y="-20" width="34" height="140" fill={`url(#${id}s)`} clipPath={`url(#${id}c)`} transform="rotate(20 50 50)" />
        <AnimatedPath animatedProps={stemProps} d="M34 26 V74" stroke={INK} strokeWidth={10} strokeLinecap="round" strokeDasharray={STEM} fill="none" />
        <AnimatedPath animatedProps={armProps} d="M64 24 L42 50 L64 76" stroke={INK} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={ARMS} fill="none" />
        <AnimatedCircle animatedProps={coinProps} cx="65" cy="50" fill={INK} />
      </Svg>
    </Animated.View>
  );
}

/** Centered loading state: the mark breathing, nothing else. */
export function Loader({ size = 56 }: { size?: number }) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Logo size={size} loading />
    </View>
  );
}
