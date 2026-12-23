// Liquid glass for surfaces that float (tab bar, header buttons, menus, toasts, tool bars): a tinted, see-through body
// with a lit rim. Cards and buttons in kit.tsx share the same rim and shadows (theme.ts) without the blur.
// After bilalgursen/liquid-glass (MIT, WebGL for React on the web) and Glassy UI (MIT). Real blur only where it is cheap (Android 12+ through expo-blur, never inside a scrolling list), a static
// frosted look everywhere else (older phones, Reduce motion, power saving, or Settings › Look & feel › Classic).
import { BlurView } from "expo-blur";
import { createContext, useContext, useEffect, useState, type ReactNode, type RefObject } from "react";
import { AccessibilityInfo, Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { Lens } from "../../modules/kosh-display/Lens";
import { useLook } from "../lib/appearance";
import { useTheme } from "./theme";

/** The view behind the floating chrome that real blur samples (Android needs one: expo-blur BlurTargetView). */
export const GlassTarget = createContext<{ ref: RefObject<any>; id: string } | null>(null);

let reduce = false;
AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { reduce = v; }).catch(() => {});
AccessibilityInfo.addEventListener?.("reduceMotionChanged", (v) => { reduce = v; });

/** Can this phone blur live without dropping frames? Android 12+ (RenderEffect), Reduce motion off. */
export const canBlur = () => Platform.OS === "ios" || (Platform.OS === "android" && Number(Platform.Version) >= 31 && !reduce);

export function useGlass() {
  const on = useLook((s) => s.glass);
  const smooth = useLook((s) => s.smooth && !s.saver);
  const [r, setR] = useState(reduce);
  useEffect(() => {
    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", setR);
    return () => sub?.remove?.();
  }, []);
  return { on, blur: on && smooth && !r && canBlur() };
}

type Props = { children?: ReactNode; style?: StyleProp<ViewStyle>; radius: number; strong?: boolean; tint?: string; live?: boolean;
  /** Real glass only: a new [id, x, y] sends a water ring from that point (dp). A first value plays as it appears. */ wave?: number[] };

/** A glass body. `live` asks for real blur of what is behind (only used by the floating tab bar). */
export function Glass({ children, style, radius, strong, tint, live, wave }: Props) {
  const t = useTheme();
  const g = useGlass();
  const target = useContext(GlassTarget);
  const real = live && g.blur && (Platform.OS === "ios" || !!target);
  // Real blur: nothing but the blurred page, its light and a lit rim. Without it (an older phone, battery saver) the body
  // is solid, so text stays readable over anything.
  const body = tint || (real ? "transparent" : t.solid);
  if (!g.on) {
    return <View style={[{ borderRadius: radius, backgroundColor: t.solid, borderWidth: 0.5, borderColor: t.sep, overflow: "hidden", boxShadow: t.liftHigh }, style]}>{children}</View>;
  }
  // Motion and layout follow the liquid-glass reference (docs/plans/research-2026-12.md §2); the material (lit rim as
  // an inset shadow, two-part soft shadow) is Glassy UI's React Native surface (MIT, src/vendor/GLASSYUI-LICENSE).
  // One view holds the children: the caller's size, padding and row layout must apply to it, or taps miss.
  return (
    <View style={[{ borderRadius: radius, borderCurve: "continuous", overflow: "hidden", boxShadow: t.liftHigh }, style]}>
      {real ? (
        // Keyed by the page: a new tab means a new blur view on that page (the target is read when it mounts).
        // The lens bends the blurred page at the edges, as a drop of water does.
        <Lens key={target?.id} pointerEvents="none" radius={radius} light={t.dark ? 0.42 : 0.3} wave={wave} style={{ position: "absolute", inset: 0 }}>
          <BlurView pointerEvents="none" intensity={strong ? 20 : 14} blurReductionFactor={2} tint="default" blurMethod="dimezisBlurViewSdk31Plus" blurTarget={target?.ref as any}
            style={{ position: "absolute", inset: 0 }} />
        </Lens>
      ) : null}
      <View pointerEvents="none" style={{ position: "absolute", inset: 0, borderRadius: radius, borderCurve: "continuous", backgroundColor: body, boxShadow: real ? t.rimDeep : t.rim }} />
      {children}
    </View>
  );
}
