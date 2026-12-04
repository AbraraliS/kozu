// Kosh UI kit: the few building blocks every screen is made of.
import * as Haptics from "expo-haptics";
import { ReactNode, createContext, forwardRef, useContext, useEffect, useRef, useState } from "react";
import { Pressable, PressableProps, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextStyle, View, ViewStyle, type TextInputInstance, type ViewInstance } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { create } from "zustand";
import { Icon, IconName } from "./Icon";
import { font, motion, nums, radius, space, type, useTheme } from "./theme";
import { Logo } from "./Logo";

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export const haptic = {
  tap: () => Haptics.selectionAsync().catch(() => {}),
  light: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  medium: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  error: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};

// ---------- Text ----------
type TProps = { onPress?: () => void; children?: ReactNode; style?: StyleProp<TextStyle>; v?: keyof typeof type; c?: "label" | "label2" | "label3" | "accent" | "green" | "red" | "blue" | "orange"; num?: boolean; lines?: number; center?: boolean; selectable?: boolean; testID?: string };
export function T({ children, style, v = "body", c = "label", num, lines, center, selectable, testID, onPress }: TProps) {
  const t = useTheme();
  return (
    <Text testID={testID} onPress={onPress} selectable={selectable} numberOfLines={lines} style={[type[v], { color: t[c] }, num && nums, center && { textAlign: "center" }, style]}>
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
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  const { outer, inner } = splitStyle(style);
  return (
    <Pressable
      ref={ref}
      pressRetentionOffset={16}
      onPressIn={(e) => {
        if (!reduced) s.set(withTiming(scaleTo, { duration: motion.press, easing: EASE_OUT }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.set(withTiming(1, { duration: motion.small, easing: EASE_OUT }));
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
/** True inside a Card: inputs there use the grey fill so they stay visible on the white card. */
export const OnSurface = createContext(false);
export function Card({ children, style, pad = true, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; pad?: boolean; testID?: string }) {
  const t = useTheme();
  return <View testID={testID} style={[{ backgroundColor: t.surface, borderRadius: radius.l, borderCurve: "continuous", overflow: "hidden" }, pad && { padding: space.l }, style]}><OnSurface.Provider value>{children}</OnSurface.Provider></View>;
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

export function Row({ icon, tint, title, sub, right, rightSub, rightColor, onPress, last, testID, chevron, children }: {
  icon?: IconName; tint?: string; title: ReactNode; sub?: ReactNode; right?: ReactNode; rightSub?: ReactNode; rightColor?: TProps["c"]; onPress?: () => void; last?: boolean; testID?: string; chevron?: boolean; children?: ReactNode;
}) {
  const t = useTheme();
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, minHeight: 60, gap: space.m }}>
      {icon ? <Bubble icon={icon} tint={tint || t.accent} size={38} /> : null}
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
    <Press testID={testID} onPress={onPress} scaleTo={0.985} accessibilityRole="button">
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
  const bg = kind === "primary" ? t.accent : kind === "secondary" ? t.fill : kind === "danger" ? t.red + "1F" : "transparent";
  const fg = kind === "primary" ? t.accentInk : kind === "danger" ? t.red : kind === "plain" ? t.accent : t.label;
  return (
    <Press testID={testID} accessibilityRole="button" accessibilityLabel={title} disabled={disabled || loading} onPress={onPress} haptics={kind === "primary"}
      style={[{ height: small ? 40 : 54, paddingHorizontal: small ? 16 : 22, borderRadius: small ? radius.pill : 16, borderCurve: "continuous", backgroundColor: bg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: disabled ? 0.4 : 1 }, style]}>
      {loading ? <Logo size={small ? 22 : 28} loading shadow={false} /> : icon ? <Icon name={icon} size={small ? 18 : 20} color={fg} /> : null}
      <Text style={[small ? type.label : type.headline, { color: fg, opacity: loading ? 0.7 : 1 }]}>{title}</Text>
    </Press>
  );
}

export function IconButton({ icon, onPress, label, tint, bg, size = 40, testID }: { icon: IconName; onPress?: () => void; label: string; tint?: string; bg?: string; size?: number; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress} scaleTo={0.9}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg ?? t.fill, alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={size * 0.5} color={tint ?? t.label} />
    </Press>
  );
}

export function Chip({ label, active, onPress, icon, testID }: { label: string; active?: boolean; onPress?: () => void; icon?: IconName; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={() => { haptic.tap(); onPress?.(); }} accessibilityRole="button" accessibilityState={{ selected: !!active }}
      style={{ height: 36, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: active ? t.label : t.fill, flexDirection: "row", alignItems: "center", gap: 6 }}>
      {icon ? <Icon name={icon} size={16} color={active ? t.bg : t.label} /> : null}
      <Text style={[type.label, { color: active ? t.bg : t.label, fontFamily: font.medium, fontSize: 14 }]}>{label}</Text>
    </Press>
  );
}

export function Segmented<K extends string>({ value, options, onChange }: { value: K; options: [K, string][]; onChange: (k: K) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", backgroundColor: t.fill, borderRadius: 12, padding: 3 }}>
      {options.map(([k, l]) => (
        <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: value === k }} onPress={() => { if (value !== k) { haptic.tap(); onChange(k); } }}
          style={{ flex: 1, height: 36, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: value === k ? t.elevated : "transparent", boxShadow: value === k ? "0 1px 4px rgba(0,0,0,0.12)" : undefined }}>
          <Text style={[type.label, { fontSize: 14, color: t.label, fontFamily: value === k ? font.semibold : font.medium }]}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// ---------- Inputs ----------
export const Field = forwardRef<TextInputInstance, TextInputProps & { label?: string; right?: ReactNode; big?: boolean }>(function Field({ label, right, big, style, ...rest }, ref) {
  const onCard = useContext(OnSurface);
  const t = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ marginBottom: space.m }}>
      {label ? <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>{label}</T> : null}
      <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: onCard ? t.fill : t.surface, borderRadius: 14, borderCurve: "continuous", borderWidth: 1.5, borderColor: focus ? t.accent : "transparent", paddingHorizontal: 14 }}>
        <TextInput
          ref={ref}
          placeholderTextColor={t.label3}
          selectionColor={t.accent}
          onFocus={(e) => { setFocus(true); rest.onFocus?.(e); }}
          onBlur={(e) => { setFocus(false); rest.onBlur?.(e); }}
          style={[big ? type.title : type.body, { flex: 1, color: t.label, minHeight: big ? 60 : 50, paddingVertical: 10 }, style]}
          {...rest}
        />
        {right}
      </View>
    </View>
  );
});

// ---------- Money ----------
const fmt = (() => {
  try {
    const f = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
    return (n: number) => f.format(n);
  } catch {
    return (n: number) => String(Math.round(n * 100) / 100);
  }
})();
export const rupees = (n: number, sign = false) => `${sign ? (n > 0 ? "+" : n < 0 ? "−" : "") : n < 0 ? "−" : ""}₹${fmt(Math.abs(n || 0))}`;
export const shortRupees = (n: number) => {
  const a = Math.abs(n);
  const s = n < 0 ? "−" : "";
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
  if (a >= 1e4) return `${s}₹${(a / 1e3).toFixed(0)}k`;
  return rupees(n);
};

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

export function Amount({ value, v = "callout", c, sign, style, short, testID, roll }: { value: number; v?: keyof typeof type; c?: TProps["c"]; sign?: boolean; style?: StyleProp<TextStyle>; short?: boolean; testID?: string; roll?: boolean }) {
  const hide = usePrivacy((s) => s.hide);
  const n = useCountUp(value, !!roll && !hide);
  return (
    <T testID={testID} v={v} c={c} num style={style}>
      {hide ? "₹ ••••" : short ? shortRupees(n) : rupees(n, sign)}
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
