// The Kozu mark: a gold coin split in two by a Z, the halves a little apart: money shared between people
// (my share, their share), the Z living in the gap. The motion is the mark itself:
// `animate` brings the two halves together and passes a glint over them (opening, lock, setup);
// `loading` parts them, turns half way round and closes again, so every spinner in the app is the logo.
// Reduced motion shows the finished mark.
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, ClipPath, Defs, G, Path, Polygon, Rect } from "react-native-svg";

const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
export const LOGO_INK = "#17161B";
/** My share is the lighter gold, theirs the deeper one (scripts/logo.mjs draws the icons with the same numbers). */
export const LOGO_HALVES = { a: "#F2C968", b: "#C8922F" } as const;

/** The Z cut, in the 100 box: top bar, diagonal, bottom bar, running past the coin's edge. */
export const Z_CUT = "M8 37 H63 L37 63 H92";
/** The upper-right half of the plane on one side of the cut. */
const HALF_A = "0,0 100,0 100,63 37,63 63,37 0,37";
const HALF_B = "0,37 63,37 37,63 100,63 100,100 0,100";
const SPLIT = 1.8; // how far each half sits from the middle when settled

export function Logo({ size = 72, animate = false, loading = false, shadow = true }: { size?: number; animate?: boolean; loading?: boolean; shadow?: boolean }) {
  const reduced = useReducedMotion();
  const play = (animate || loading) && !reduced;
  // Small marks: no engraved ring, a wider cut, so the Z stays clear at 16 px.
  const tiny = size < 40;
  const cut = tiny ? 7.4 : 5.6;
  const split = useSharedValue(play && !loading ? 15 : SPLIT);
  const shine = useSharedValue(-70);
  const tile = useSharedValue(play && !loading ? 0 : 1);
  const spin = useSharedValue(0);

  useEffect(() => {
    if (!play) return;
    const rm = ReduceMotion.System;
    if (loading) {
      // Part, turn half way round, meet: the Z reads the same upside down, so every half turn lands on the mark.
      const beat = (to: number, ms: number) => withTiming(to, { duration: ms, easing: EASE_IN_OUT });
      split.set(withRepeat(withSequence(beat(SPLIT + 3.4, 300), beat(SPLIT, 420), withTiming(SPLIT, { duration: 260 })), -1));
      spin.set(withRepeat(withSequence(withTiming(0, { duration: 90 }), beat(180, 640), withTiming(180, { duration: 250 })), -1));
      return () => { cancelAnimation(split); cancelAnimation(spin); };
    }
    // The two halves come in from their corners and meet; the light passes once they touch.
    tile.set(withTiming(1, { duration: 240, easing: EASE_OUT, reduceMotion: rm }));
    split.set(withDelay(60, withSpring(SPLIT, { duration: 620, dampingRatio: 0.68, reduceMotion: rm })));
    shine.set(withDelay(420, withTiming(170, { duration: 820, easing: EASE_IN_OUT, reduceMotion: rm })));
  }, [play, loading]);

  // Each half slides along the cut's diagonal: up-right and down-left.
  const aProps = useAnimatedProps(() => ({ transform: [{ translateX: split.get() }, { translateY: -split.get() }] }));
  const bProps = useAnimatedProps(() => ({ transform: [{ translateX: -split.get() }, { translateY: split.get() }] }));
  const shineProps = useAnimatedProps(() => ({ x: shine.get() }));
  const tileStyle = useAnimatedStyle(() => ({ opacity: tile.get(), transform: [{ scale: 0.92 + tile.get() * 0.08 }] }));
  const coinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.get()}deg` }] }));
  const id = `z${size}`;

  const coin = (g: "a" | "b") => (
    <>
      <Circle cx="50" cy="50" r="33" fill={LOGO_HALVES[g]} />
      {tiny ? null : <Circle cx="50" cy="50" r="28.4" stroke="#6B470C" strokeOpacity={0.34} strokeWidth={0.8} fill="none" />}
      {tiny ? null : <Circle cx="50" cy="50" r="27.7" stroke="#FFF6D8" strokeOpacity={0.38} strokeWidth={0.6} fill="none" />}
      <Circle cx="50" cy="50" r="32.6" stroke="#FFF1C4" strokeOpacity={0.4} strokeWidth={0.9} fill="none" />
    </>
  );

  return (
    <Animated.View style={[{ width: size, height: size, borderRadius: size * 0.28, borderCurve: "continuous", backgroundColor: LOGO_INK },
      { boxShadow: `${shadow ? `0px ${Math.round(size * 0.07)}px ${Math.round(size * 0.2)}px rgba(0,0,0,0.26), ` : ""}inset 0px 1px 0px rgba(255,255,255,0.30), inset 0px 0px 0px 0.5px rgba(255,255,255,0.10)` }, tileStyle] as any}
      accessibilityRole={loading ? "progressbar" : "image"} accessibilityLabel={loading ? "Loading" : "Kozu"}>
      <Animated.View style={coinStyle}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <ClipPath id={`${id}a`}><Polygon points={HALF_A} /></ClipPath>
          <ClipPath id={`${id}b`}><Polygon points={HALF_B} /></ClipPath>
          <ClipPath id={`${id}c`}><Circle cx="50" cy="50" r="33" /></ClipPath>
        </Defs>
        <AnimatedG animatedProps={aProps}><G clipPath={`url(#${id}a)`}>{coin("a")}</G></AnimatedG>
        <AnimatedG animatedProps={bProps}><G clipPath={`url(#${id}b)`}>{coin("b")}</G></AnimatedG>
        {/* A lit edge, then the cut itself in the tile's colour, so the gap stays clean while the halves move */}
        {loading ? null : <G clipPath={`url(#${id}c)`}><Path d={Z_CUT} stroke="#FFF3CC" strokeOpacity={0.62} strokeWidth={cut + 1} strokeLinejoin="round" fill="none" /></G>}
        <Path d={Z_CUT} stroke={LOGO_INK} strokeWidth={cut} strokeLinejoin="round" fill="none" />
        {animate && !loading ? (
          <G clipPath={`url(#${id}c)`}>
            <AnimatedRect animatedProps={shineProps} y="-20" width="12" height="140" fill="#FFFFFF" fillOpacity={0.4} transform="rotate(20 50 50)" />
          </G>
        ) : null}
      </Svg>
      </Animated.View>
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
