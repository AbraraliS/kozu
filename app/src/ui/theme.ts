// Kozu design tokens. Semantic colours that follow the system light/dark setting, one accent
// (treasury gold), money colours, a type scale on Inter with tabular figures, and the spacing grid.
import { createContext, useContext } from "react";
import { useColorScheme } from "react-native";
import { useLook } from "../lib/appearance";

// Tokens follow the liquid-glass reference (docs/plans/liquid-glass-catalog.md): a soft grey backdrop so glass and
// cards read as layers, near-black / near-white ink, the reference blue for controls. Kozu's gold stays as `gold`
// (logo, money highlights).
const light = {
  bg: "#E9EAEE", // one flat colour: no gradients anywhere (owner's choice)
  surface: "rgba(255,255,255,0.52)", // clear glass over the page
  solid: "#F3F4FA", // where something moves underneath and must not show (a held row, a sheet)
  surface2: "rgba(255,255,255,0.40)",
  elevated: "#F8F9FD",
  label: "#1D1D1F",
  label2: "#54545E",
  label3: "rgba(84,84,94,0.72)",
  sep: "rgba(0,0,0,0.08)",
  fill: "rgba(255,255,255,0.34)", // recessed well
  fill2: "rgba(255,255,255,0.60)", // highlighted row
  accent: "#3291FF",
  accentInk: "#FFFFFF",
  accentSoft: "rgba(50,145,255,0.14)",
  gold: "#B8862B",
  green: "#1F9D55",
  red: "#FF383C",
  blue: "#0088FF",
  orange: "#E8850C",
  purple: "#8E4FE0",
  scrim: "rgba(0,0,0,0.30)",
  glassFill: "rgba(255,255,255,0.52)", // clear glass (buttons, inputs on the page)
  glassLine: "rgba(255,255,255,0.75)",
  thumb: "rgba(255,255,255,0.58)", // selected tab pill
  // Glass edges and shadows from Glassy UI (MIT, src/vendor/GLASSYUI-LICENSE): a lit top edge and a hairline all round.
  rim: "inset 1px 1px 0px rgba(255,255,255,0.92), inset -1px -1px 0px rgba(255,255,255,0.62), inset 0px 0px 0px 0.5px rgba(255,255,255,0.40)",
  // Floating glass: the light also pools inside, along the top left and the bottom right, as it does in water.
  rimDeep: "inset 1px 1px 0px rgba(255,255,255,0.95), inset -1px -1px 0px rgba(255,255,255,0.60), inset 0px 0px 0px 0.5px rgba(70,80,120,0.10), inset -2px -3px 6px -3px rgba(80,90,130,0.16)",
  lift: "0px 1px 2px rgba(0,0,0,0.05), 0px 8px 24px -6px rgba(0,0,0,0.12)",
  liftHigh: "0px 2px 6px rgba(0,0,0,0.06), 0px 28px 56px -18px rgba(0,0,0,0.26)",
  glass: true,
  dark: false,
};
const dark: typeof light = {
  bg: "#0D0D10",
  surface: "rgba(255,255,255,0.075)",
  solid: "#1E1E23",
  surface2: "rgba(255,255,255,0.09)",
  elevated: "#29292F",
  label: "#F5F5F7",
  label2: "#A9ABB8",
  label3: "rgba(169,171,184,0.70)",
  sep: "rgba(255,255,255,0.08)",
  fill: "rgba(255,255,255,0.08)",
  fill2: "rgba(255,255,255,0.16)",
  accent: "#3291FF",
  accentInk: "#FFFFFF",
  accentSoft: "rgba(50,145,255,0.18)",
  gold: "#E6BF63",
  green: "#4ADE80",
  red: "#FF4245",
  blue: "#0091FF",
  orange: "#FFB547",
  purple: "#C49BFF",
  scrim: "rgba(0,0,0,0.55)",
  glassFill: "rgba(255,255,255,0.10)",
  glassLine: "rgba(255,255,255,0.15)",
  thumb: "rgba(255,255,255,0.20)",
  rim: "inset 1px 1px 0px rgba(255,255,255,0.32), inset -1px -1px 0px rgba(255,255,255,0.15), inset 0px 0px 0px 0.5px rgba(255,255,255,0.10)",
  rimDeep: "inset 1px 1px 0px rgba(255,255,255,0.46), inset -1px -1px 0px rgba(255,255,255,0.24), inset 3px 4px 8px -3px rgba(255,255,255,0.20), inset -3px -5px 10px -4px rgba(255,255,255,0.12)",
  lift: "0px 1px 2px rgba(0,0,0,0.18), 0px 8px 24px -4px rgba(0,0,0,0.28)",
  liftHigh: "0px 2px 6px rgba(0,0,0,0.20), 0px 30px 60px -18px rgba(0,0,0,0.55)",
  glass: true,
  dark: true,
};
export type Theme = typeof light;
// Classic: the same layout without the glass. Solid white (or dark grey) cards and controls on a flat page, thin
// lines instead of lit rims, no pools of light. Cheaper to draw too.
const NONE = "0px 0px 0px rgba(0,0,0,0)";
const classicLight: Theme = { ...light, bg: "#F2F2F7", surface: "#FFFFFF", solid: "#FFFFFF", elevated: "#FFFFFF", label2: "#6E6E75", label3: "rgba(110,110,117,0.62)", fill: "rgba(0,0,0,0.055)", fill2: "rgba(0,0,0,0.08)", thumb: "#FFFFFF", surface2: "#F2F2F7", glassFill: "#FFFFFF", glassLine: "rgba(0,0,0,0.14)",
  rim: NONE, rimDeep: NONE, lift: NONE, liftHigh: "0px 4px 16px rgba(0,0,0,0.14)", glass: false };
const classicDark: Theme = { ...dark, bg: "#000000", surface: "#1C1C1E", solid: "#1C1C1E", label2: "#8D8D95", label3: "rgba(141,141,149,0.62)", fill: "rgba(255,255,255,0.06)", fill2: "rgba(255,255,255,0.12)", thumb: "#404040", surface2: "#2C2C2E", elevated: "#2C2C2E", glassFill: "#2C2C2E", glassLine: "rgba(255,255,255,0.16)",
  rim: NONE, rimDeep: NONE, lift: NONE, liftHigh: "0px 4px 16px rgba(0,0,0,0.6)", glass: false };
export const themes = { light, dark, classicLight, classicDark };

/** Forces light or dark for a part of the screen: a dark note on a light phone gets light tools. */
export const DarkCtx = createContext<boolean | null>(null);
export function useTheme(): Theme {
  const phone = useColorScheme() === "dark";
  const glass = useLook((s) => s.glass);
  const isDark = useContext(DarkCtx) ?? phone;
  return glass ? (isDark ? dark : light) : isDark ? classicDark : classicLight;
}

export const font = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
};

// Type scale (size / line height / letter spacing). Display sizes are tracked in like iOS.
export const type = {
  hero: { fontFamily: font.bold, fontSize: 40, lineHeight: 46, letterSpacing: -1.2 },
  largeTitle: { fontFamily: font.bold, fontSize: 32, lineHeight: 38, letterSpacing: -0.8 },
  title: { fontFamily: font.bold, fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
  title3: { fontFamily: font.semibold, fontSize: 20, lineHeight: 25, letterSpacing: -0.3 },
  headline: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 },
  body: { fontFamily: font.regular, fontSize: 17, lineHeight: 23, letterSpacing: -0.2 },
  callout: { fontFamily: font.regular, fontSize: 16, lineHeight: 21, letterSpacing: -0.15 },
  sub: { fontFamily: font.regular, fontSize: 15, lineHeight: 20, letterSpacing: -0.1 },
  footnote: { fontFamily: font.regular, fontSize: 13, lineHeight: 18, letterSpacing: 0 },
  caption: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, letterSpacing: 0.1 },
  label: { fontFamily: font.semibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.2 },
} as const;
export const nums = { fontVariant: ["tabular-nums" as const] };

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 28 };
// Corners from the reference: menu row 16, menu/select 24, card 28, dialog 38; controls are full pills.
export const radius = { s: 12, m: 16, l: 24, xl: 28, card: 28, dialog: 38, pill: 999 };

// Motion (see animate-expo): ease-out for UI, springs only under a finger.
export const motion = {
  press: 120,
  small: 180,
  popIn: 110, // a menu, a calendar or a dialog fading in
  popOut: 90,
  sheet: { duration: 300, dampingRatio: 0.8 },
  settle: { duration: 400, dampingRatio: 1 },
};
// Springs from the reference, as ω (rad/s) / ζ: stiffness = ω², damping = 2ζω (mass 1).
const spring = (w: number, z: number) => ({ mass: 1, stiffness: w * w, damping: 2 * z * w });
export const springs = {
  press: spring(16, 0.6), // swell / settle of a pressed control
  jelly: spring(15, 0.32), // a small glass control let go: two soft wobbles
  travel: spring(14, 0.75), // a lens or thumb travelling to its new place
  follow: spring(40, 1), // following the finger
  land: spring(15, 0.7), // switch thumb landing
  menuOpen: spring((2 * Math.PI) / 0.38, 0.86), // the reference takes 0.94 s; a menu opened all day has to be quicker
};
