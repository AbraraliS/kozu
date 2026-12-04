// Kosh design tokens. Semantic colours that follow the system light/dark setting, one accent
// (treasury gold), money colours, a type scale on Inter with tabular figures, and the spacing grid.
import { useColorScheme } from "react-native";

const light = {
  bg: "#F2F2F7",
  surface: "#FFFFFF",
  surface2: "#F2F2F7",
  elevated: "#FFFFFF",
  label: "#0B0B0F",
  label2: "rgba(60,60,67,0.66)",
  label3: "rgba(60,60,67,0.36)",
  sep: "rgba(60,60,67,0.14)",
  fill: "rgba(118,118,128,0.12)",
  fill2: "rgba(118,118,128,0.2)",
  accent: "#B8862B",
  accentInk: "#FFFFFF",
  accentSoft: "rgba(184,134,43,0.14)",
  green: "#1F9D55",
  red: "#E5483F",
  blue: "#0A7AFF",
  orange: "#E8850C",
  purple: "#8E4FE0",
  scrim: "rgba(0,0,0,0.32)",
  dark: false,
};
const dark: typeof light = {
  // Not pure black: a soft graphite base so cards read as layers, still easy on OLED at night.
  bg: "#0E0E11",
  surface: "#1B1B1F",
  surface2: "#25252A",
  elevated: "#3A3A40",
  label: "#F4F4F6",
  label2: "rgba(235,235,245,0.66)",
  label3: "rgba(235,235,245,0.36)",
  sep: "rgba(255,255,255,0.09)",
  fill: "rgba(120,120,132,0.22)",
  fill2: "rgba(120,120,132,0.32)",
  accent: "#E6BF63",
  accentInk: "#1A1407",
  accentSoft: "rgba(230,191,99,0.16)",
  green: "#4ADE80",
  red: "#FF6B63",
  blue: "#5AA9FF",
  orange: "#FFB547",
  purple: "#C49BFF",
  scrim: "rgba(0,0,0,0.62)",
  dark: true,
};
export type Theme = typeof light;
export const themes = { light, dark };

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? dark : light;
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
export const radius = { s: 10, m: 14, l: 20, xl: 26, card: 18, pill: 999 };

// Motion (see animate-expo): ease-out for UI, springs only under a finger.
export const motion = {
  press: 120,
  small: 180,
  sheet: { duration: 300, dampingRatio: 0.8 },
  settle: { duration: 400, dampingRatio: 1 },
};
