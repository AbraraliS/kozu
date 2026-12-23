// Kozu UI kit: the few building blocks every screen is made of.
import * as Haptics from "expo-haptics";
import { ReactNode, createContext, forwardRef, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, PressableProps, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextStyle, View, ViewStyle, type TextInputInstance, type ViewInstance } from "react-native";
import Animated, { Easing, interpolate, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import { create } from "zustand";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { Icon, IconName } from "./Icon";
import { font, motion, nums, radius, space, springs, type, useTheme } from "./theme";
import { useLook } from "../lib/appearance";
import { Logo } from "./Logo";
import { formatMoney, hiddenMoney, homeCurrency, onHomeCurrency } from "../lib/currency";

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

// Settings > General > Vibration turns every haptic off.
let hapticsOn = true;
export const setHapticsOn = (on: boolean) => { hapticsOn = on; };
const buzz = (f: () => Promise<unknown>) => (hapticsOn ? f().catch(() => {}) : Promise.resolve());
export const haptic = {
  tap: () => buzz(() => Haptics.selectionAsync()),
  light: () => buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  medium: () => buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () => buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  error: () => buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};

// ---------- Text ----------
type TProps = { onPress?: () => void; children?: ReactNode; style?: StyleProp<TextStyle>; v?: keyof typeof type; c?: "label" | "label2" | "label3" | "accent" | "green" | "red" | "blue" | "orange"; num?: boolean; lines?: number; center?: boolean; selectable?: boolean; testID?: string };
/** Hindi and Gujarati marks sit above and below the line: give them room and no letter spacing (which breaks
 *  conjuncts), so nothing is cut off. */
const INDIC = /[ऀ-෿]/;
export const scriptFix = (text: unknown, size: number) => (typeof text === "string" && INDIC.test(text) ? { lineHeight: Math.round(size * 1.55), letterSpacing: 0 } : null);

export function T({ children, style, v = "body", c = "label", num, lines, center, selectable, testID, onPress }: TProps) {
  const t = useTheme();
  return (
    <Text testID={testID} onPress={onPress} selectable={selectable} numberOfLines={lines} style={[type[v], { color: t[c] }, num && nums, center && { textAlign: "center" }, scriptFix(children, (StyleSheet.flatten(style)?.fontSize as number) || type[v].fontSize), style]}>
      {children}
    </Text>
  );
}

// ---------- Press feedback: scale 0.97 on press-in, 120ms ease-out, no re-render ----------
export const Press = forwardRef<ViewInstance, PressableProps & { style?: StyleProp<ViewStyle>; scaleTo?: number; children?: ReactNode; haptics?: boolean }>(function Press(
  { style, scaleTo = 0.97, children, onPressIn, onPressOut, onPress, haptics = false, ...rest },
  ref,
) {
  const s = useSharedValue(1);
  const reduced = useReducedMotion();
  const jelly = useLook((x) => x.glass) && !reduced;
  // Glass: a small control swells under the finger and wobbles back like jelly (wide while it is short, then the other
  // way); rows and cards only sink. Classic: one plain step in and out.
  const swell = jelly && scaleTo < 0.97;
  const a = useAnimatedStyle(() => { const v = s.get(); return { transform: swell ? [{ scaleX: v }, { scaleY: 1 + (v - 1) * 0.35 }] : [{ scale: v }] }; });
  const { outer, inner } = splitStyle(style);
  return (
    <Pressable
      ref={ref}
      pressRetentionOffset={16}
      onPressIn={(e) => {
        if (!reduced) s.set(swell ? withSpring(1.07, springs.press) : withTiming(scaleTo, { duration: motion.press, easing: EASE_OUT }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.set(reduced ? 1 : jelly ? withSpring(1, swell ? springs.jelly : springs.press) : withTiming(1, { duration: motion.press, easing: EASE_OUT }));
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptics) haptic.tap();
        onPress?.(e);
      }}
      {...rest}
      style={outer}
    >
      <Animated.View style={[inner, a]}>{children}</Animated.View>
    </Pressable>
  );
});

// Size and placement belong to the Pressable (so "31%" widths and flex resolve against the real parent);
// looks belong to the inner view, which fills it.
const LAYOUT = new Set(["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf",
  "margin", "marginTop", "marginBottom", "marginLeft", "marginRight", "marginHorizontal", "marginVertical", "marginStart", "marginEnd",
  "position", "top", "bottom", "left", "right", "start", "end", "zIndex", "aspectRatio"]);
function splitStyle(style: StyleProp<ViewStyle>) {
  const flat = (StyleSheet.flatten(style) || {}) as Record<string, any>;
  const outer: Record<string, any> = {};
  const inner: Record<string, any> = {};
  for (const k in flat) (LAYOUT.has(k) ? outer : inner)[k] = flat[k];
  if (outer.width != null || outer.flex != null || outer.flexGrow != null || outer.alignSelf === "stretch") inner.width = "100%";
  if (outer.height != null || outer.aspectRatio != null || outer.minHeight != null) inner.flexGrow = 1;
  return { outer: outer as ViewStyle, inner: inner as ViewStyle };
}

// ---------- Surfaces ----------
/** The lit edge of a glass surface. Sits on top of the content and lets touches through. */
export function Rim({ radius: r }: { radius: number }) {
  const t = useTheme();
  if (!t.glass) return null;
  return <View pointerEvents="none" style={{ position: "absolute", inset: 0, borderRadius: r, borderCurve: "continuous", boxShadow: t.rim }} />;
}
/** True inside a Card: inputs there use the grey fill so they stay visible on the white card. */
export const OnSurface = createContext(false);
export function Card({ children, style, pad = true, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; pad?: boolean; testID?: string }) {
  const t = useTheme();
  // Reference card: 28 corners, soft lift in light; a faint top-lit hairline in dark. One shadow layer (cheap).
  return (
    <View testID={testID} style={[{ backgroundColor: t.surface, borderRadius: radius.card, borderCurve: "continuous", overflow: "hidden" },
      { boxShadow: t.lift }, pad && { padding: space.l }, style]}>
      <OnSurface.Provider value>{children}</OnSurface.Provider>
      <Rim radius={radius.card} />
    </View>
  );
}

export function Section({ title, action, onAction, children, style }: { title?: string; action?: string; onAction?: () => void; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ marginTop: space.xxl }, style]}>
      {(title || action) && (
        <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: space.xs, marginBottom: space.s }}>
          <T v="title3">{title}</T>
          {action ? (
            <Pressable hitSlop={12} onPress={onAction}>
              <T v="sub" c="accent">{action}</T>
            </Pressable>
          ) : null}
        </View>
      )}
      {children}
    </View>
  );
}

export function Bubble({ icon, tint, size = 40, filled = false }: { icon: IconName; tint: string; size?: number; filled?: boolean }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2.6, borderCurve: "continuous", backgroundColor: filled ? tint : tint + "22", alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={size * 0.52} color={filled ? "#fff" : tint} weight={filled ? "fill" : "duotone"} />
    </View>
  );
}

export function Row({ icon, lead, tint, tile, title, sub, right, rightSub, rightColor, onPress, onLongPress, last, testID, chevron, children }: {
  icon?: IconName; /** Drawn in place of the icon: a person's circle. */ lead?: ReactNode; tint?: string; tile?: boolean; title: ReactNode; sub?: ReactNode; right?: ReactNode; rightSub?: ReactNode; rightColor?: TProps["c"]; onPress?: () => void; onLongPress?: () => void; last?: boolean; testID?: string; chevron?: boolean; children?: ReactNode;
}) {
  const t = useTheme();
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, minHeight: 60, gap: space.m }}>
      {lead ?? (icon ? (tile ? <Bubble icon={icon} tint={tint || t.accent} size={32} filled /> : <Bubble icon={icon} tint={tint || t.accent} size={38} />) : null)}
      <View style={{ flex: 1, paddingVertical: space.m, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderColor: t.sep, flexDirection: "row", alignItems: "center", gap: space.s, alignSelf: "stretch" }}>
        <View style={{ flex: 1, justifyContent: "center" }}>
          {typeof title === "string" ? <T v="callout" lines={1}>{title}</T> : title}
          {sub ? typeof sub === "string" ? <T v="footnote" c="label2" lines={1}>{sub}</T> : sub : null}
        </View>
        {right != null || rightSub != null ? (
          <View style={{ alignItems: "flex-end" }}>
            {typeof right === "string" ? <T v="callout" c={rightColor} num style={{ fontFamily: font.semibold }}>{right}</T> : right}
            {rightSub ? typeof rightSub === "string" ? <T v="footnote" c="label2" num>{rightSub}</T> : rightSub : null}
          </View>
        ) : null}
        {children}
        {chevron ? <Icon name="right" size={16} color={t.label3} /> : null}
      </View>
    </View>
  );
  return onPress ? (
    <Press testID={testID} onPress={onPress} onLongPress={onLongPress} scaleTo={0.985} accessibilityRole="button">
      {body}
    </Press>
  ) : (
    <View testID={testID}>{body}</View>
  );
}

// ---------- Buttons ----------
export function Button({ title, onPress, kind = "primary", icon, disabled, loading, style, testID, small }: {
  title: string; onPress?: () => void; kind?: "primary" | "secondary" | "plain" | "danger"; icon?: IconName; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle>; testID?: string; small?: boolean;
}) {
  const t = useTheme();
  // Reference buttons: full pills, 48 (or 40) tall. Primary is tinted; secondary is clear glass with a hairline.
  const bg = kind === "primary" ? t.accent : kind === "secondary" ? t.glassFill : kind === "danger" ? t.red + "1F" : "transparent";
  const fg = kind === "primary" ? t.accentInk : kind === "danger" ? t.red : kind === "plain" ? t.accent : t.label;
  return (
    <Press testID={testID} accessibilityRole="button" accessibilityLabel={title} disabled={disabled || loading} onPress={onPress} haptics={kind === "primary"}
      style={[{ height: small ? 40 : 50, paddingHorizontal: small ? 16 : 24, borderRadius: radius.pill, borderCurve: "continuous", backgroundColor: bg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: disabled ? 0.4 : 1 },
        kind === "secondary" && { borderWidth: StyleSheet.hairlineWidth, borderColor: t.glassLine, boxShadow: t.rim },
        // Tinted glass: a lit top edge and a soft shadow in its own colour.
        kind === "primary" && t.glass && { boxShadow: `inset 0px 1px 0px rgba(255,255,255,0.45), inset 0px 0px 0px 1px rgba(255,255,255,0.14)${t.dark ? "" : ", 0px 6px 16px -4px rgba(50,145,255,0.42)"}` }, style]}>
      {loading ? <Logo size={small ? 22 : 28} loading shadow={false} /> : icon ? <Icon name={icon} size={small ? 18 : 20} color={fg} /> : null}
      <Text style={[small ? type.label : type.headline, { color: fg, opacity: loading ? 0.7 : 1, fontSize: small ? 14 : 16 }]}>{title}</Text>
    </Press>
  );
}

/** Round glass button. Swells a little under the finger and settles on a spring, like the reference's glass. */
export function IconButton({ icon, onPress, label, tint, bg, size = 40, testID }: { icon: IconName; onPress?: () => void; label: string; tint?: string; bg?: string; size?: number; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress} scaleTo={1.08}
      style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg ?? t.glassFill, alignItems: "center", justifyContent: "center" },
        bg == null && { borderWidth: StyleSheet.hairlineWidth, borderColor: t.glassLine, boxShadow: t.rim }]}>
      <Icon name={icon} size={size * 0.5} color={tint ?? t.label} />
    </Press>
  );
}

export function Chip({ label, active, onPress, onLongPress, icon, testID }: { label: string; active?: boolean; onPress?: () => void; onLongPress?: () => void; icon?: IconName; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={() => { haptic.tap(); onPress?.(); }} onLongPress={onLongPress} accessibilityRole="button" accessibilityState={{ selected: !!active }}
      style={[{ height: 36, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: active ? t.thumb : t.fill, flexDirection: "row", alignItems: "center", gap: 6 },
        active && { boxShadow: t.dark ? t.rim : `${t.rim}, 0px 1px 4px rgba(0,0,0,0.12)` }]}>
      {icon ? <Icon name={icon} size={16} color={active ? t.label : t.label2} /> : null}
      <Text style={[type.label, { color: active ? t.label : t.label2, fontFamily: font.semibold, fontSize: 14 }, scriptFix(label, 14)]}>{label}</Text>
    </Press>
  );
}

/** How fast something slides, 0 to 1, for the jelly look: it stretches along the way and gets back its shape on landing. */
export function useStretch(x: SharedValue<number>, step: number, on: boolean) {
  const v = useSharedValue(0);
  useAnimatedReaction(() => x.get(), (now, last) => {
    if (!on || last == null || !step) return;
    const speed = Math.min(1, Math.abs(now - last) / (step * 0.12));
    v.set(v.get() + (speed - v.get()) * 0.35);
  }, [on, step]);
  return v;
}

/** iOS segmented control with a sliding thumb. Tap a segment, or slide a finger along it: the thumb
 *  follows, ticks on each segment, and lifting selects. Works inside the swipeable home too, because
 *  the control claims the sideways drag before the pager does. */
export function Segmented<K extends string>({ value, options, onChange }: { value: K; options: [K, string][]; onChange: (k: K) => void }) {
  const t = useTheme();
  const [w, setW] = useState(0);
  const n = options.length;
  const seg = w ? (w - 8) / n : 0;
  const idx = Math.max(0, options.findIndex(([k]) => k === value));
  const [hover, setHover] = useState<number | null>(null);
  const x = useSharedValue(0);
  const lens = useSharedValue(0); // 0 = resting pill, 1 = lens under the finger
  const reduced = useReducedMotion();
  const last = useRef(-1);
  useEffect(() => { if (seg) x.set(reduced ? idx * seg : withSpring(idx * seg, springs.travel)); }, [idx, seg]);
  const at = (px: number) => { "worklet"; return Math.max(0, Math.min(n - 1, Math.floor((px - 4) / (seg || 1)))); };
  const over = (i: number) => { if (i !== last.current) { last.current = i; haptic.tap(); setHover(i); } };
  const pick = (i: number) => { last.current = -1; setHover(null); if (options[i] && options[i][0] !== value) onChange(options[i][0]); };
  const pan = Gesture.Pan()
    .activeOffsetX([-4, 4])
    .failOffsetY([-12, 12])
    .onStart((e) => { lens.set(withSpring(1, springs.press)); scheduleOnRN(over, at(e.x)); })
    .onUpdate((e) => {
      const px = Math.max(0, Math.min((n - 1) * seg, e.x - 4 - seg / 2));
      x.set(withSpring(px, springs.follow));
      scheduleOnRN(over, at(e.x));
    })
    .onEnd((e) => { const i = at(e.x); x.set(withSpring(i * seg, springs.travel)); scheduleOnRN(pick, i); })
    .onFinalize(() => { lens.set(withSpring(0, springs.travel)); scheduleOnRN(setHover, null); });
  const tap = Gesture.Tap().onEnd((e, ok) => { if (ok) scheduleOnRN(pick, at(e.x)); });
  // The lens grows 12% wider and a little taller while it follows the finger, then settles back into the pill.
  const pull = useStretch(x, seg, t.glass && !reduced);
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { scaleX: 1 + 0.12 * lens.get() + pull.get() * 0.26 }, { scaleY: 1 + 0.2 * lens.get() - pull.get() * 0.2 }] }));
  const on = hover ?? idx;
  return (
    <GestureDetector gesture={Gesture.Race(pan, tap)}>
      <View accessibilityRole="tablist" onLayout={(e) => setW(e.nativeEvent.layout.width)}
        style={{ flexDirection: "row", backgroundColor: t.fill, borderRadius: radius.pill, padding: 4 }}>
        {seg ? (
          <Animated.View pointerEvents="none" style={[{ position: "absolute", top: 4, left: 4, width: seg, height: 36, borderRadius: 18, borderCurve: "continuous", backgroundColor: t.thumb,
            boxShadow: t.dark ? "0 2px 8px rgba(0,0,0,0.45)" : "0 2px 8px rgba(0,0,0,0.10), 0 0 0 0.5px rgba(0,0,0,0.04)" }, thumb]} />
        ) : null}
        {options.map(([k, l], i) => (
          <View key={k} accessibilityRole="tab" accessibilityLabel={l} accessibilityState={{ selected: value === k }}
            style={{ flex: 1, height: 36, alignItems: "center", justifyContent: "center" }}>
            <Text style={[type.label, { fontSize: 14, color: on === i ? t.label : t.label2, fontFamily: on === i ? font.semibold : font.medium }]}>{l}</Text>
          </View>
        ))}
      </View>
    </GestureDetector>
  );
}

/** Swipe the content sideways to move to the next or previous inner tab (for full screens, not the
 *  swipeable home, where a sideways swipe changes the home page). */
export function SwipeTabs<K extends string>({ value, keys, onChange, children }: { value: K; keys: K[]; onChange: (k: K) => void; children: ReactNode }) {
  const i = keys.indexOf(value);
  const go = (d: number) => { const k = keys[i + d]; if (k) { haptic.tap(); onChange(k); } };
  const pan = Gesture.Pan()
    .activeOffsetX([-24, 24])
    .failOffsetY([-16, 16])
    .onEnd((e) => {
      if (e.translationX < -60 || e.velocityX < -600) scheduleOnRN(go, 1);
      else if (e.translationX > 60 || e.velocityX > 600) scheduleOnRN(go, -1);
    });
  return <GestureDetector gesture={pan}><View collapsable={false} style={{ flex: 1 }}>{children}</View></GestureDetector>;
}

// ---------- Switch ----------
/** The reference's glass switch: a pill track that fills with the accent, and a frosted thumb that stretches
 *  while pressed and lands on a spring. Tap to toggle (or slide). Use instead of React Native's Switch. */
export function Toggle({ value, onValueChange, disabled, testID, label }: { value: boolean; onValueChange?: (v: boolean) => void; disabled?: boolean; testID?: string; label?: string }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const on = useSharedValue(value ? 1 : 0);
  const held = useSharedValue(0);
  useEffect(() => { on.set(reduced ? (value ? 1 : 0) : withSpring(value ? 1 : 0, springs.land)); }, [value]);
  const W = 58, H = 30, TH = 26, TW = 32, PAD = 2;
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.get(), [0, 1], [t.dark ? "#34353B" : "#C6C5C9", t.accent]) }));
  const thumb = useAnimatedStyle(() => {
    const w = TW + 10 * held.get(); // stretches while held (reference: ×1.55 of a narrower thumb)
    return { width: w, transform: [{ translateX: interpolate(on.get(), [0, 1], [PAD, W - PAD - w]) }] };
  });
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value, disabled }} disabled={disabled} hitSlop={8}
      onPressIn={() => held.set(withSpring(1, springs.press))}
      onPressOut={() => held.set(withSpring(0, springs.press))}
      onPress={() => { haptic.tap(); onValueChange?.(!value); }}
      style={{ opacity: disabled ? 0.4 : 1 }}>
      <Animated.View style={[{ width: W, height: H, borderRadius: H / 2, justifyContent: "center" }, track]}>
        <Animated.View style={[{ position: "absolute", left: 0, height: TH, borderRadius: TH / 2, backgroundColor: "#FFFFFF",
          boxShadow: "0 2px 6px rgba(0,0,0,0.18), 0 0 0 0.5px rgba(0,0,0,0.04)" }, thumb]} />
      </Animated.View>
    </Pressable>
  );
}

// ---------- Inputs ----------
export const Field = forwardRef<TextInputInstance, TextInputProps & { label?: string; right?: ReactNode; big?: boolean }>(function Field({ label, right, big, style, secureTextEntry, ...rest }, ref) {
  const onCard = useContext(OnSurface);
  const t = useTheme();
  const [focus, setFocus] = useState(false);
  // Every password box gets an eye to show what was typed; it hides again when the box closes.
  const [shown, setShown] = useState(false);
  // What is typed is kept here and shown at once; the screen's value only replaces it when the screen itself
  // changes it (a scan filled it, a key was detected). Round-tripping every keystroke through the screen made
  // Android boxes drop letters or jump the cursor ("I can only paste").
  const outer = rest.value;
  const [text, setText] = useState(outer);
  const sent = useRef(outer);
  useEffect(() => { if (outer !== sent.current) { sent.current = outer; setText(outer); } }, [outer]);
  const controlled = outer !== undefined;
  return (
    <View style={{ marginBottom: space.m }}>
      {label ? <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>{label}</T> : null}
      <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: onCard ? t.fill : t.glassFill, borderRadius: rest.multiline ? radius.m + 2 : 25, borderCurve: "continuous", borderWidth: 1.5,
        borderColor: focus ? t.accent : onCard ? "transparent" : t.glassLine, paddingHorizontal: 16 }}>
        <TextInput
          ref={ref}
          placeholderTextColor={t.label3}
          selectionColor={t.accent}
          onFocus={(e) => { setFocus(true); rest.onFocus?.(e); }}
          onBlur={(e) => { setFocus(false); rest.onBlur?.(e); }}
          style={[big ? type.title : type.body, { flex: 1, color: t.label, minHeight: big ? 60 : 50, paddingVertical: 10 }, style]}
          secureTextEntry={!!secureTextEntry && !shown}
          // A box that grows with its text must not scroll itself: on Android it would catch the page's vertical
          // swipe and the screen felt stuck. Boxes with a maxHeight still scroll inside.
          scrollEnabled={rest.scrollEnabled ?? !(rest.multiline && !StyleSheet.flatten(style)?.maxHeight)}
          {...rest}
          {...(controlled ? { value: text, onChangeText: (v: string) => { setText(v); sent.current = v; rest.onChangeText?.(v); } } : {})}
        />
        {secureTextEntry ? (
          <Pressable testID={rest.testID ? `${rest.testID}-eye` : undefined} accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"}
            hitSlop={10} onPress={() => { setShown((v) => !v); haptic.tap(); }} style={{ width: 40, height: 44, alignItems: "center", justifyContent: "center", marginRight: -8 }}>
            <Icon name={shown ? "eyeOff" : "eye"} size={20} color={t.label2} />
          </Pressable>
        ) : null}
        {right}
      </View>
    </View>
  );
});

// ---------- Money ----------
// Formatting lives in lib/currency (home currency from settings); the old names stay for call sites.
export const rupees = (n: number, sign = false) => formatMoney(n, homeCurrency(), { sign });
export const shortRupees = (n: number) => formatMoney(n, homeCurrency(), { short: true });
export const money = rupees;
/** Re-render when the home currency changes; returns its code. */
export const useHomeCurrency = () => useSyncExternalStore(onHomeCurrency, homeCurrency, homeCurrency);

export const usePrivacy = create<{ hide: boolean; toggle(): void }>((set) => ({ hide: false, toggle: () => set((s) => ({ hide: !s.hide })) }));

/** Counts from the old value to the new one in ~0.5 s (ease-out). Runs only when the value changes. */
function useCountUp(value: number, on: boolean) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (!on || reduced || from.current === value) { from.current = value; setShown(value); return; }
    const a = from.current, start = Date.now(), dur = 520;
    let raf = 0;
    const tick = () => {
      const k = Math.min(1, (Date.now() - start) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(a + (value - a) * e));
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value, on, reduced]);
  return on ? shown : value;
}

/** An amount in the home currency, or in `currency` (a page kept in its own currency). */
export function Amount({ value, v = "callout", c, sign, style, short, testID, roll, currency }: { value: number; v?: keyof typeof type; c?: TProps["c"]; sign?: boolean; style?: StyleProp<TextStyle>; short?: boolean; testID?: string; roll?: boolean; currency?: string }) {
  const hide = usePrivacy((s) => s.hide);
  const homeCode = useHomeCurrency();
  const code = currency || homeCode;
  const n = useCountUp(value, !!roll && !hide);
  return (
    <T testID={testID} v={v} c={c} num style={style}>
      {hide ? hiddenMoney(code) : formatMoney(n, code, { short, sign })}
    </T>
  );
}

// ---------- Misc ----------
export function Empty({ icon, title, sub, action, onAction }: { icon?: IconName; title: string; sub?: string; action?: string; onAction?: () => void }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: 32, gap: 8 }}>
      {icon ? <Bubble icon={icon} tint={t.accent} size={56} /> : null}
      <T v="headline" center style={{ marginTop: icon ? 8 : 0 }}>{title}</T>
      {sub ? <T v="sub" c="label2" center>{sub}</T> : null}
      {action ? <Button title={action} onPress={onAction} small style={{ marginTop: 12 }} /> : null}
    </View>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.sep, marginLeft: inset }} />;
}
