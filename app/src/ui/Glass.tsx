// Liquid glass for a few floating surfaces only (tab bar, plus menu, menus, toasts, sheets' footers): a tinted,
// see-through body with a bright rim and a soft gloss on top, and a press that swells a little.
// Idea from bilalgursen/liquid-glass (MIT, WebGL for React on the web); this is our own React Native take, no code
// copied: real blur only where it is cheap (Android 12+ through expo-blur, never inside a scrolling list), a static
// frosted look everywhere else (older phones, Reduce motion, power saving, or Settings › Look & feel › Glass off).
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { createContext, useContext, useEffect, useState, type ReactNode, type RefObject } from "react";
import { AccessibilityInfo, Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { useSettings } from "../lib/hooks";
import { useTheme } from "./theme";

/** The view behind the floating chrome that real blur samples (Android needs one: expo-blur BlurTargetView). */
export const GlassTarget = createContext<{ ref: RefObject<any>; id: string } | null>(null);

let reduce = false;
AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { reduce = v; }).catch(() => {});
AccessibilityInfo.addEventListener?.("reduceMotionChanged", (v) => { reduce = v; });

/** Can this phone blur live without dropping frames? Android 12+ (RenderEffect), Reduce motion off. */
export const canBlur = () => Platform.OS === "ios" || (Platform.OS === "android" && Number(Platform.Version) >= 31 && !reduce);

export function useGlass() {
  const s = useSettings();
  const [r, setR] = useState(reduce);
  useEffect(() => {
    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", setR);
    return () => sub?.remove?.();
  }, []);
  const on = s.glass !== "off";
  return { on, blur: on && !r && canBlur() };
}

type Props = { children?: ReactNode; style?: StyleProp<ViewStyle>; radius: number; strong?: boolean; tint?: string; live?: boolean };

/** A glass body. `live` asks for real blur of what is behind (only used by the floating tab bar). */
export function Glass({ children, style, radius, strong, tint, live }: Props) {
  const t = useTheme();
  const g = useGlass();
  const target = useContext(GlassTarget);
  const real = live && g.blur && (Platform.OS === "ios" || !!target);
  // Without real blur the body is nearly opaque, so text stays readable over anything.
  const body = tint || (t.dark ? (real ? "rgba(36,36,40,0.55)" : "rgba(38,38,42,0.94)") : real ? "rgba(255,255,255,0.58)" : "rgba(255,255,255,0.95)");
  const rim = t.dark ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.9)";
  const edge = t.dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)";
  if (!g.on) {
    return <View style={[{ borderRadius: radius, backgroundColor: t.surface, borderWidth: 0.5, borderColor: t.sep, overflow: "hidden" }, style]}>{children}</View>;
  }
  // Recipe from the liquid-glass reference (docs/plans/research-2026-12.md §2): a tight and a wide soft shadow on
  // an unclipped wrapper, ~60% tint, a thin rim lit from above (not a bright ring), and a soft top sheen.
  const shadow = t.dark ? "0 3px 10px rgba(0,0,0,0.30), 0 22px 55px rgba(0,0,0,0.34)" : "0 3px 10px rgba(20,20,40,0.045), 0 20px 48px rgba(20,20,40,0.105)";
  return (
    <View style={[{ borderRadius: radius, boxShadow: shadow }, style]}>
      <View style={{ flex: 1, borderRadius: radius, overflow: "hidden", borderWidth: 0.5, borderColor: edge }}>
        {real ? (
          // Keyed by the page: a new tab means a new blur view on that page (the target is read when it mounts).
          <BlurView key={target?.id} pointerEvents="none" intensity={strong ? 60 : 40} tint={t.dark ? "dark" : "light"} blurMethod="dimezisBlurViewSdk31Plus" blurTarget={target?.ref as any}
            style={{ position: "absolute", inset: 0 }} />
        ) : null}
        <View pointerEvents="none" style={{ position: "absolute", inset: 0, backgroundColor: body }} />
        {/* Sheen: light falling softly on the top of the glass */}
        <LinearGradient pointerEvents="none" colors={t.dark ? ["rgba(255,255,255,0.07)", "rgba(255,255,255,0)"] : ["rgba(255,255,255,0.45)", "rgba(255,255,255,0)"]}
          start={{ x: 0, y: 0 }} end={{ x: 0, y: 0.45 }} style={{ position: "absolute", left: 0, right: 0, top: 0, height: "50%" }} />
        {/* Rim: a hairline, bright where the light hits the top edge, fading down the sides */}
        <LinearGradient pointerEvents="none" colors={[rim, "rgba(255,255,255,0)"]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 0.5 }}
          style={{ position: "absolute", inset: 0, borderRadius: radius, opacity: t.dark ? 0.5 : 0.8, padding: 1 }}>
          <View style={{ flex: 1, borderRadius: Math.max(0, radius - 1), backgroundColor: "transparent" }} />
        </LinearGradient>
        {children}
      </View>
    </View>
  );
}
