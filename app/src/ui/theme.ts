// Kozu design tokens. Semantic colours that follow the system light/dark setting, one accent
// (treasury gold), money colours, a type scale on Inter with tabular figures, and the spacing grid.
import { createContext, useContext } from "react";
import { useColorScheme } from "react-native";

// Tokens follow the liquid-glass reference (docs/plans/liquid-glass-catalog.md): a soft grey backdrop so glass and
// cards read as layers, near-black / near-white ink, the reference blue for controls. Kozu's gold stays as `gold`
// (logo, money highlights).
const light = {
  bg: "#E4E5E8", // reference backdrop #dedfe2, a touch lighter for long reading
  surface: "#FAFAFB", // card: white 85% over the backdrop
  surface2: "#EDEEF1",
  elevated: "#FFFFFF",
  label: "#1D1D1F",
  label2: "#6E6E75",
  label3: "rgba(110,110,117,0.62)",
  sep: "rgba(0,0,0,0.08)",
  fill: "rgba(0,0,0,0.055)", // recessed well
  fill2: "rgba(0,0,0,0.08)", // highlighted row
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
  glassFill: "rgba(255,255,255,0.60)", // clear glass (buttons, inputs on the page)
  glassLine: "rgba(0,0,0,0.10)",
  thumb: "#FFFFFF", // selected tab pill
  // Glass edges and shadows from Glassy UI (MIT, src/vendor/GLASSYUI-LICENSE): a lit top edge and a hairline all round.
  rim: "inset 0px 1px 0px rgba(255,255,255,0.90), inset 0px 0px 0px 1px rgba(255,255,255,0.55)",
  lift: "0px 1px 2px rgba(0,0,0,0.05), 0px 8px 24px -6px rgba(0,0,0,0.12)",
  liftHigh: "0px 2px 6px rgba(0,0,0,0.06), 0px 28px 56px -18px rgba(0,0,0,0.26)",
  ambient: "radial-gradient(circle at 12% 0%, rgba(120,170,255,0.20) 0%, rgba(120,170,255,0) 46%), radial-gradient(circle at 100% 34%, rgba(233,196,106,0.16) 0%, rgba(233,196,106,0) 42%)",
  dark: false,
};
const dark: typeof light = {
  bg: "#17181C",
  surface: "#222324", // card: #282828 at 62% over the backdrop
  surface2: "#2A2C31",
  elevated: "#34353B",
  label: "#F5F5F7",
  label2: "#8D8D95",
  label3: "rgba(141,141,149,0.62)",
  sep: "rgba(255,255,255,0.08)",
  fill: "rgba(255,255,255,0.06)",
  fill2: "rgba(255,255,255,0.12)",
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
  thumb: "#404040",
  rim: "inset 0px 1px 0px rgba(255,255,255,0.20), inset 0px 0px 0px 1px rgba(255,255,255,0.07)",
  lift: "0px 1px 2px rgba(0,0,0,0.18), 0px 8px 24px -4px rgba(0,0,0,0.28)",
  liftHigh: "0px 2px 6px rgba(0,0,0,0.20), 0px 30px 60px -18px rgba(0,0,0,0.55)",
  ambient: "radial-gradient(circle at 12% 0%, rgba(70,110,210,0.20) 0%, rgba(70,110,210,0) 46%), radial-gradient(circle at 100% 34%, rgba(184,134,43,0.12) 0%, rgba(184,134,43,0) 42%)",
  dark: true,
};
export type Theme = typeof light;
export const themes = { light, dark };

/** Forces light or dark for a part of the screen: a dark note on a light phone gets light tools. */
export const DarkCtx = createContext<boolean | null>(null);
export function useTheme(): Theme {
  const phone = useColorScheme() === "dark";
  return useContext(DarkCtx) ?? phone ? dark : light;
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
  sheet: { duration: 300, dampingRatio: 0.8 },
  settle: { duration: 400, dampingRatio: 1 },
};
// Springs from the reference, as ω (rad/s) / ζ: stiffness = ω², damping = 2ζω (mass 1).
const spring = (w: number, z: number) => ({ mass: 1, stiffness: w * w, damping: 2 * z * w });
export const springs = {
  press: spring(16, 0.6), // swell / settle of a pressed control
  travel: spring(14, 0.75), // a lens or thumb travelling to its new place
  follow: spring(40, 1), // following the finger
  land: spring(15, 0.7), // switch thumb landing
  menuOpen: spring((2 * Math.PI) / 0.94, 0.82),
  menuClose: spring((2 * Math.PI) / 0.56, 0.9),
};
