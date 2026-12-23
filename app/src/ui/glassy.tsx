// The rest of Glassy UI's React Native set in Kozu's tokens: avatar, badge, notice, progress, skeleton, spinner, check,
// radio, slider and fold. Shapes, tones and timings follow glassyui.com (MIT, src/vendor/GLASSYUI-LICENSE).
// Classic keeps the shapes and drops the lit edges. Everything holds still when the phone asks for less motion.
import { useEffect, useState, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { Easing, cancelAnimation, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Icon, type IconName } from "./Icon";
import { EASE_OUT, Press, T, haptic } from "./kit";
import { font, radius, springs, useTheme } from "./theme";

export type Tone = "neutral" | "blue" | "green" | "orange" | "red" | "purple";
const TONES: Record<"light" | "dark", Record<Tone, { fill: string; ink: string; tint: string }>> = {
  dark: {
    neutral: { fill: "rgba(58,58,62,0.88)", ink: "#F5F5F7", tint: "142,142,147" }, blue: { fill: "rgba(20,48,84,0.88)", ink: "#A8D0FF", tint: "120,183,255" },
    green: { fill: "rgba(22,60,48,0.88)", ink: "#7CEBC0", tint: "51,214,159" }, orange: { fill: "rgba(70,54,22,0.88)", ink: "#FFD27A", tint: "255,189,56" },
    red: { fill: "rgba(76,30,44,0.88)", ink: "#FFA6B7", tint: "255,92,122" }, purple: { fill: "rgba(44,36,92,0.88)", ink: "#C7B8FF", tint: "155,128,255" },
  },
  light: {
    neutral: { fill: "rgba(236,236,239,0.88)", ink: "#222224", tint: "142,142,147" }, blue: { fill: "rgba(229,241,255,0.88)", ink: "#0054B3", tint: "0,103,217" },
    green: { fill: "rgba(224,247,238,0.88)", ink: "#08603F", tint: "20,168,116" }, orange: { fill: "rgba(255,243,219,0.88)", ink: "#824C00", tint: "232,150,12" },
    red: { fill: "rgba(255,229,236,0.88)", ink: "#A8113A", tint: "232,52,90" }, purple: { fill: "rgba(237,232,255,0.88)", ink: "#5532D0", tint: "106,76,240" },
  },
};
function useTone(tone: Tone) {
  const t = useTheme();
  const c = TONES[t.dark ? "dark" : "light"][tone];
  return { ...c, edge: t.glass ? `inset 0px 1px 0px rgba(255,255,255,${t.dark ? 0.12 : 0.9}), inset 0px 0px 0px 0.5px rgba(${c.tint},0.42)` : undefined };
}

/** A small word in a tone: "Allotted", "Late", "Closed". */
export function Badge({ label, tone = "neutral", dot }: { label: string; tone?: Tone; dot?: boolean }) {
  const c = useTone(tone);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: c.fill, boxShadow: c.edge }}>
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: `rgb(${c.tint})` }} /> : null}
      <T lines={1} style={{ fontSize: 12, lineHeight: 16, fontFamily: font.semibold, color: c.ink }}>{label}</T>
    </View>
  );
}

const NOTICE_ICON: Record<Tone, IconName> = { neutral: "info", blue: "info", green: "checkCircle", orange: "warn", red: "warn", purple: "ask" };
/** One short thing to know, in place, where it matters. Tap to act on it when it leads somewhere. */
export function Notice({ children, tone = "orange", icon, onPress, testID, style }: { children: string; tone?: Tone; icon?: IconName; onPress?: () => void; testID?: string; style?: StyleProp<ViewStyle> }) {
  const c = useTone(tone);
  const box = [{ flexDirection: "row" as const, alignItems: "center" as const, gap: 12, minHeight: 44, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 18, borderCurve: "continuous" as const, backgroundColor: c.fill, boxShadow: c.edge }, style];
  const inside = (
    <>
      <Icon name={icon || NOTICE_ICON[tone]} size={20} color={c.ink} />
      <T v="footnote" style={{ flex: 1, color: c.ink }}>{children}</T>
      {onPress ? <Icon name="right" size={14} color={c.ink} /> : null}
    </>
  );
  return onPress ? <Press testID={testID} accessibilityRole="button" onPress={onPress} scaleTo={0.98} style={box}>{inside}</Press>
    : <View testID={testID} accessible accessibilityRole="alert" style={box}>{inside}</View>;
}

const PAIRS = [["#5B8DEF", "#3B5BDB"], ["#36B58B", "#14806A"], ["#F0A13A", "#D9731A"], ["#EF6C8B", "#C93A66"], ["#9B80FF", "#6A4CF0"], ["#3FB6D3", "#1B7FA6"], ["#8E95A5", "#626A7C"]];
const toneOf = (s: string) => PAIRS[[...s].reduce((n, ch) => (n * 31 + ch.codePointAt(0)!) >>> 0, 7) % PAIRS.length];
const initials = (s: string) => { const w = s.trim().split(/\s+/).filter(Boolean); return ((w[0] ? [...w[0]][0] : "?") + (w.length > 1 ? [...w[w.length - 1]][0] : "")).toUpperCase(); };
/** A name as a coloured circle. The same name always gets the same colour. `square` for sites and apps. */
export function Avatar({ name, size = 40, square }: { name: string; size?: number; square?: boolean }) {
  const t = useTheme();
  const [a, b] = toneOf(name.trim().toLowerCase());
  return (
    <View importantForAccessibility="no-hide-descendants" style={[{ width: size, height: size, borderRadius: square ? size / 3.1 : size / 2, borderCurve: "continuous", alignItems: "center", justifyContent: "center", backgroundColor: b },
      t.glass && { boxShadow: "inset 0px 1px 0px rgba(255,255,255,0.45), inset 0px 0px 0px 0.5px rgba(255,255,255,0.22)" }]}>
      <T style={{ color: "#FFFFFF", fontFamily: font.semibold, fontSize: size * 0.38, lineHeight: size * 0.5 }}>{square ? initials(name)[0] : initials(name)}</T>
    </View>
  );
}

/** How far along, 0 to 1. The whole pill slides in, so its leading end stays round. */
export function Progress({ value, color, height = 8, label, style }: { value: number; color?: string; height?: number; label?: string; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const p = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const at = useSharedValue(p);
  useEffect(() => { at.set(reduced ? p : withTiming(p, { duration: 280, easing: EASE_OUT })); }, [p, reduced]);
  const fill = useAnimatedStyle(() => ({ transform: [{ translateX: `${(at.get() - 1) * 100}%` }] }));
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.floor(p * 100) }}
      style={[{ height, borderRadius: height / 2, backgroundColor: t.fill2, overflow: "hidden" }, t.glass && { boxShadow: "inset 0px 1px 2px rgba(0,0,0,0.12)" }, style]}>
      <Animated.View style={[{ width: "100%", height, borderRadius: height / 2, backgroundColor: color || t.accent }, fill]} />
    </View>
  );
}

function useLoop(ms: number) {
  const reduced = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    v.set(withRepeat(withTiming(1, { duration: ms, easing: Easing.linear }), -1));
    return () => cancelAnimation(v);
  }, [reduced]);
  return v;
}
/** A ring that turns while something short loads. */
export function Spinner({ size = 24, color, label = "Loading" }: { size?: number; color?: string; label?: string }) {
  const t = useTheme();
  const turn = useLoop(900);
  const ink = color || t.accent;
  const w = Math.max(2, size / 11);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 360}deg` }] }));
  const ring: ViewStyle = { position: "absolute", inset: 0, borderRadius: size / 2, borderWidth: w };
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={{ width: size, height: size }}>
      <View style={[ring, { borderColor: ink, opacity: 0.2 }]} />
      <Animated.View style={[ring, { borderColor: "transparent", borderTopColor: ink, borderRightColor: ink }, spin]} />
    </View>
  );
}
/** Quiet rows in the shape of what is coming. */
export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  const t = useTheme();
  const v = useLoop(1600);
  const breathe = useAnimatedStyle(() => ({ opacity: interpolate(v.get(), [0, 0.5, 1], [1, 0.5, 1]) }));
  const bar = (width: `${number}%`, height: number) => <View style={{ width, height, borderRadius: height / 2, backgroundColor: t.fill2 }} />;
  return (
    <Animated.View accessibilityLabel="Loading" accessibilityState={{ busy: true }} style={[{ padding: 16, gap: 20 }, breathe]}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.fill2 }} />
          <View style={{ flex: 1, gap: 8 }}>{bar(i % 2 ? "48%" : "62%", 13)}{bar("34%", 10)}</View>
        </View>
      ))}
    </Animated.View>
  );
}

/** The small well of a checkbox or radio. It draws only; the row around it takes the tap. */
export function CheckMark({ on, round, size = 24 }: { on: boolean; round?: boolean; size?: number }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => { v.set(reduced ? (on ? 1 : 0) : withSpring(on ? 1 : 0, springs.press)); }, [on, reduced]);
  const cover = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, v.get())) }));
  const mark = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(v.get(), [0, 1], [0.5, 1]) }] }));
  const r = round ? size / 2 : size * 0.34;
  return (
    <View style={[{ width: size, height: size, borderRadius: r, borderCurve: "continuous", backgroundColor: t.fill, borderWidth: 1.5, borderColor: t.label3 }, t.glass && { boxShadow: "inset 0px 1px 2px rgba(0,0,0,0.10)" }]}>
      <Animated.View style={[{ position: "absolute", inset: -1.5, borderRadius: r, borderCurve: "continuous", backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }, t.glass && { boxShadow: "inset 0px 1px 0px rgba(255,255,255,0.45)" }, cover]}>
        <Animated.View style={mark}>
          {round ? <View style={{ width: size * 0.38, height: size * 0.38, borderRadius: size, backgroundColor: t.accentInk }} /> : <Icon name="check" size={size * 0.68} color={t.accentInk} weight="bold" />}
        </Animated.View>
      </Animated.View>
    </View>
  );
}
/** One of a few, each on its own line. */
export function RadioRows<K extends string | number>({ value, options, onChange, testID }: { value: K; options: readonly (readonly [K, string])[]; onChange: (k: K) => void; testID?: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" testID={testID}>
      {options.map(([k, label], i) => (
        <Press key={k} testID={testID ? `${testID}-${k}` : undefined} accessibilityRole="radio" accessibilityState={{ checked: k === value }} accessibilityLabel={label} scaleTo={0.99} onPress={() => { haptic.tap(); onChange(k); }}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 16, borderBottomWidth: i === options.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
          <T v="body" style={{ flex: 1 }}>{label}</T>
          <CheckMark round on={k === value} size={22} />
        </Press>
      ))}
    </View>
  );
}

const TW = 32, TH = 24;
/** Whole steps from 0 to `steps`. The knob swells and clears under the finger; the value is given when it is let go. */
export function Slider({ value, steps, onChange, onSlide, label, say, testID }: { value: number; steps: number; onChange: (n: number) => void; onSlide?: (n: number) => void; label: string; /** The value in words, for the screen reader. */ say: (n: number) => string; testID?: string }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const w = useSharedValue(0), x = useSharedValue(value / steps), held = useSharedValue(0), step = useSharedValue(value);
  const [now, setNow] = useState(value);
  useEffect(() => { step.set(value); setNow(value); x.set(reduced ? value / steps : withSpring(value / steps, springs.land)); }, [value, steps]);
  const tick = (n: number) => { setNow(n); haptic.tap(); onSlide?.(n); };
  const put = (n: number) => { const v = Math.max(0, Math.min(steps, n)); if (v !== value) onChange(v); };
  const move = (px: number) => {
    "worklet";
    const at = Math.max(0, Math.min(1, (px - TW / 2) / Math.max(1, w.get() - TW)));
    x.set(at);
    const n = Math.round(at * steps);
    if (n !== step.get()) { step.set(n); scheduleOnRN(tick, n); }
  };
  const end = () => { "worklet"; held.set(withSpring(0, springs.press)); x.set(withSpring(step.get() / steps, springs.land)); scheduleOnRN(put, step.get()); };
  // Sideways only, so a list under the finger still scrolls.
  const pan = Gesture.Pan().activeOffsetX([-6, 6]).failOffsetY([-10, 10]).onStart((e) => { held.set(withSpring(1, springs.press)); move(e.x); }).onUpdate((e) => move(e.x)).onEnd(end);
  const tap = Gesture.Tap().onEnd((e) => { move(e.x); end(); });
  const fill = useAnimatedStyle(() => ({ width: TW / 2 + x.get() * Math.max(0, w.get() - TW) }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() * Math.max(0, w.get() - TW) }, { scaleX: reduced ? 1 : 1 + 0.3 * held.get() }, { scaleY: reduced ? 1 : 1 + 0.4 * held.get() }] }));
  return (
    <GestureDetector gesture={Gesture.Race(pan, tap)}>
      <View testID={testID} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: say(now) }} accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => put(value + (e.nativeEvent.actionName === "increment" ? 1 : -1))}
        onLayout={(e) => w.set(e.nativeEvent.layout.width)} style={{ height: 44, justifyContent: "center" }}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: t.fill2, overflow: "hidden" }}><Animated.View style={[{ height: 8, borderRadius: 4, backgroundColor: t.accent }, fill]} /></View>
        <Animated.View style={[{ position: "absolute", left: 0, width: TW, height: TH, borderRadius: TH / 2, backgroundColor: "#FFFFFF", boxShadow: "0px 2px 6px rgba(0,0,0,0.18), 0px 0px 0px 0.5px rgba(0,0,0,0.06)" }, knob]} />
      </View>
    </GestureDetector>
  );
}

/** A heading that opens what is under it. Closed parts are not drawn, so they cost nothing. */
export function Fold({ title, count, open: first = false, children, testID }: { title: string; count?: number; open?: boolean; children: ReactNode; testID?: string }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(first);
  const v = useSharedValue(first ? 1 : 0);
  useEffect(() => { v.set(reduced ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: 200, easing: EASE_OUT })); }, [open]);
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${v.get() * 90}deg` }] }));
  const show = useAnimatedStyle(() => ({ opacity: v.get(), transform: [{ translateY: (1 - v.get()) * -6 }] }));
  return (
    <View>
      <Press testID={testID} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title} scaleTo={0.99} onPress={() => { haptic.tap(); setOpen(!open); }}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 4 }}>
        <T v="headline" style={{ flex: 1 }}>{title}</T>
        {count ? <Badge label={String(count)} /> : null}
        <Animated.View style={turn}><Icon name="right" size={16} color={t.label2} /></Animated.View>
      </Press>
      {open ? <Animated.View style={show}>{children}</Animated.View> : null}
    </View>
  );
}

/** A row of named shortcuts. Used instead of bare icons, so nobody has to guess. */
export function Tiles({ items, style }: { items: { testID: string; icon: IconName; label: string; hint?: string; onPress: () => void }[]; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: "row", gap: 8 }, style]}>
      {items.map((x) => (
        <Press key={x.testID} testID={x.testID} accessibilityRole="button" accessibilityLabel={x.hint || x.label} onPress={() => { haptic.tap(); x.onPress(); }} scaleTo={0.95}
          style={{ flex: 1, minHeight: 66, borderRadius: radius.l, borderCurve: "continuous", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: t.surface, boxShadow: t.glass ? `${t.rim}, ${t.lift}` : undefined }}>
          <Icon name={x.icon} size={22} color={t.accent} weight="duotone" />
          <T v="caption" lines={1}>{x.label}</T>
        </Press>
      ))}
    </View>
  );
}
