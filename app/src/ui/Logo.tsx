// The Kozu mark: a gold coin split in two by a Z, the halves a little apart: money shared between people
// (my share, their share), the Z living in the gap. The motion is the mark itself:
// `animate` settles the whole coin, then splits it along the Z and passes a light over it (lock, setup);
// `loading` keeps the halves breathing apart and together, so every spinner in the app is the logo.
// Reduced motion shows the finished mark.
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, Polygon, RadialGradient, Rect, Stop } from "react-native-svg";

const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
export const LOGO_INK = "#121116";
export const LOGO_GOLD = ["#FBE7B0", "#D9A945", "#A87418"] as const;

/** The Z cut, in the 100 box: top bar, diagonal, bottom bar, running past the coin's edge. */
export const Z_CUT = "M8 37 H63 L37 63 H92";
/** The upper-right half of the plane on one side of the cut. */
const HALF_A = "0,0 100,0 100,63 37,63 63,37 0,37";
const HALF_B = "0,37 63,37 37,63 100,63 100,100 0,100";
const SPLIT = 1.8; // how far each half sits from the middle when settled

export function Logo({ size = 72, animate = false, loading = false, shadow = true }: { size?: number; animate?: boolean; loading?: boolean; shadow?: boolean }) {
  const reduced = useReducedMotion();
  const play = (animate || loading) && !reduced;
  const split = useSharedValue(play ? 0 : SPLIT);
  const shine = useSharedValue(-70);
  const tile = useSharedValue(play ? 0 : 1);

  useEffect(() => {
    if (!play) return;
    const rm = ReduceMotion.System;
    tile.set(withTiming(1, { duration: 280, easing: EASE_OUT, reduceMotion: rm }));
    const open = withDelay(260, withSpring(SPLIT, { duration: 520, dampingRatio: 0.62, reduceMotion: rm }));
    split.set(loading
      ? withSequence(open, withRepeat(withSequence(withTiming(0.4, { duration: 620, easing: EASE_IN_OUT }), withTiming(SPLIT + 0.8, { duration: 620, easing: EASE_IN_OUT })), -1, true))
      : open);
    const pass = withTiming(170, { duration: 950, easing: EASE_IN_OUT, reduceMotion: rm });
    shine.set(loading
      ? withDelay(600, withRepeat(withSequence(withTiming(-70, { duration: 0 }), pass, withTiming(170, { duration: 700 })), -1))
      : withDelay(600, pass));
  }, [play, loading]);

  // Each half slides out along the cut's diagonal: up-right and down-left.
  const aProps = useAnimatedProps(() => ({ transform: [{ translateX: split.get() }, { translateY: -split.get() }] }));
  const bProps = useAnimatedProps(() => ({ transform: [{ translateX: -split.get() }, { translateY: split.get() }] }));
  const shineProps = useAnimatedProps(() => ({ x: shine.get() }));
  const tileStyle = useAnimatedStyle(() => ({ opacity: tile.get(), transform: [{ scale: 0.9 + tile.get() * 0.1 }] }));
  const id = `z${size}`;

  const coin = (
    <>
      <Circle cx="50" cy="50" r="33" fill={`url(#${id}g)`} />
      <Circle cx="50" cy="50" r="33" fill={`url(#${id}l)`} />
      <Circle cx="50" cy="50" r="28.6" stroke="#5E400B" strokeOpacity={0.12} strokeWidth={0.9} fill="none" />
    </>
  );

  return (
    <Animated.View style={[{ width: size, height: size, borderRadius: size * 0.28 }, shadow ? { boxShadow: `0 ${Math.round(size * 0.06)}px ${Math.round(size * 0.18)}px rgba(0,0,0,0.22)` } : null, tileStyle]}
      accessibilityRole={loading ? "progressbar" : "image"} accessibilityLabel={loading ? "Loading" : "Kozu"}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={`${id}g`} x1="0.15" y1="0.1" x2="0.85" y2="0.95">
            <Stop offset="0" stopColor={LOGO_GOLD[0]} />
            <Stop offset="0.5" stopColor={LOGO_GOLD[1]} />
            <Stop offset="1" stopColor={LOGO_GOLD[2]} />
          </LinearGradient>
          <RadialGradient id={`${id}l`} cx="0.35" cy="0.28" r="0.6">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.35" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </RadialGradient>
          <LinearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
            <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.5" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </LinearGradient>
          <ClipPath id={`${id}a`}><Polygon points={HALF_A} /></ClipPath>
          <ClipPath id={`${id}b`}><Polygon points={HALF_B} /></ClipPath>
          <ClipPath id={`${id}c`}><Circle cx="50" cy="50" r="33" /></ClipPath>
        </Defs>
        <Rect width="100" height="100" rx="28" fill={LOGO_INK} />
        <AnimatedG animatedProps={aProps}><G clipPath={`url(#${id}a)`}>{coin}</G></AnimatedG>
        <AnimatedG animatedProps={bProps}><G clipPath={`url(#${id}b)`}>{coin}</G></AnimatedG>
        {/* the cut itself, always the tile's colour, so the gap stays clean while the halves move */}
        <Path d={Z_CUT} stroke={LOGO_INK} strokeWidth={5.4} strokeLinejoin="round" fill="none" />
        <G clipPath={`url(#${id}c)`}>
          <AnimatedRect animatedProps={shineProps} y="-20" width="30" height="140" fill={`url(#${id}s)`} transform="rotate(20 50 50)" />
        </G>
      </Svg>
    </Animated.View>
  );
}

/** Centered loading state: the coin breathing, nothing else. */
export function Loader({ size = 56 }: { size?: number }) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Logo size={size} loading />
    </View>
  );
}
