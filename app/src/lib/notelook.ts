// How a note looks: paper, colour or gradient, own photo, font, text size and width. One pure place, so the phone,
// the writing page and the web draw the same thing, and text stays readable on every choice in light and dark
// (tests/notelook.test.ts checks the contrast).
export type NoteStyle = {
  /** Background: a colour or gradient id from TINTS. */
  tint?: string;
  paper?: "lines" | "grid" | "dots";
  /** An own photo behind the text: the id of one encrypted photo, however many notes use it. */
  photo?: string;
  font?: "serif" | "mono" | "hand";
  /** Text size in percent, 85..140. */
  size?: number;
  wide?: boolean;
};
/** light and dark colours, one or two (a soft gradient from the top). */
export type Tint = { id: string; label: string; light: [string, string?]; dark: [string, string?] };
export const TINTS: Tint[] = [
  { id: "sand", label: "Sand", light: ["#F6E7B8"], dark: ["#332C16"] },
  { id: "leaf", label: "Leaf", light: ["#D9EBD2"], dark: ["#1D2E1B"] },
  { id: "sky", label: "Sky", light: ["#D6E4F5"], dark: ["#18283B"] },
  { id: "rose", label: "Rose", light: ["#F3D9E2"], dark: ["#361E27"] },
  { id: "lilac", label: "Lilac", light: ["#E6DDF5"], dark: ["#282038"] },
  { id: "stone", label: "Stone", light: ["#E9E4DA"], dark: ["#2B2823"] },
  { id: "dawn", label: "Dawn", light: ["#FFE3CF", "#F7D6E6"], dark: ["#3A2419", "#331C2C"] },
  { id: "sea", label: "Sea", light: ["#CFEFEA", "#D3E2FA"], dark: ["#14302D", "#182640"] },
  { id: "dusk", label: "Dusk", light: ["#DCD8FA", "#F6DCEB"], dark: ["#211F42", "#351D31"] },
  { id: "meadow", label: "Meadow", light: ["#E2F2C9", "#CDEBDD"], dark: ["#26331A", "#17322A"] },
  { id: "night", label: "Night", light: ["#1B2036", "#2A2145"], dark: ["#12162A", "#1E1735"] },
];
export const PAPERS = [["plain", "Plain"], ["lines", "Lines"], ["grid", "Grid"], ["dots", "Dots"]] as const;
export const FONTS = [["sans", "Clean"], ["serif", "Serif"], ["mono", "Typewriter"], ["hand", "Handwritten"]] as const;
export const SIZES = [85, 100, 115, 130] as const;

/** Colours older Kozu versions stored as a hex value (`color`) are the first six tints. */
export const tintOfColor = (hex?: string) => TINTS.find((x) => x.light[0].toLowerCase() === String(hex || "").toLowerCase())?.id;

export const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
export function contrast(a: string, b: string) {
  const lum = (h: string) => { const [r, g, c] = hexRgb(h).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * c; };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const INK = { light: { label: "#1D1D1F", label2: "#56565C" }, dark: { label: "#F5F5F7", label2: "#B4B4BC" } };
export type Look = {
  /** The page is dark (white ink), whatever the phone's setting. */
  dark: boolean;
  /** One plain colour, for bars around the page and cards in the list. */
  bg: string;
  bg2?: string;
  label: string;
  label2: string;
  photo?: string;
  /** CSS custom properties for the writing page and the web. */
  vars: Record<string, string>;
};

const FAMILY = {
  sans: `Inter, "Noto Sans Devanagari", "Noto Sans Gujarati", system-ui, sans-serif`,
  serif: `"Noto Serif", Georgia, "Noto Serif Devanagari", "Noto Serif Gujarati", serif`,
  mono: `"Droid Sans Mono", ui-monospace, Consolas, monospace`,
  hand: `"Dancing Script", "Segoe Print", "Bradley Hand", cursive`,
};

/** What a note shows: its own style, else the owner's default for all notes; `color` is the older single colour. */
export function noteLook(n: { style?: NoteStyle; color?: string } | null | undefined, all: NoteStyle | undefined, darkPhone: boolean, page: string): Look {
  const own = n?.style;
  const s: NoteStyle = own || (n?.color ? { ...all, photo: undefined, tint: tintOfColor(n.color) } : all) || {};
  const tint = TINTS.find((x) => x.id === s.tint);
  // A colour this version does not know (from the web's older palette): kept in light, softened in dark.
  const odd = !own && n?.color && !tint && /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : undefined;
  const [bg, bg2] = tint ? (darkPhone ? tint.dark : tint.light) : odd ? [darkPhone ? mix(odd, "#17181C", 0.78) : mix(odd, "#FFFFFF", 0.55)] : [page];
  const dark = contrast(bg, "#FFFFFF") > contrast(bg, "#1D1D1F");
  const ink = dark ? INK.dark : INK.light;
  const line = dark ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.09)";
  const paper = s.paper === "lines" ? `repeating-linear-gradient(transparent 0 calc(var(--lh) - 1px), ${line} calc(var(--lh) - 1px) var(--lh))`
    : s.paper === "grid" ? `repeating-linear-gradient(${line} 0 1px, transparent 1px 24px), repeating-linear-gradient(90deg, ${line} 0 1px, transparent 1px 24px)`
    : s.paper === "dots" ? `radial-gradient(circle, ${dark ? "rgba(255,255,255,.22)" : "rgba(0,0,0,.2)"} 1.1px, transparent 1.4px)` : "none";
  const size = Math.max(85, Math.min(140, Number(s.size) || 100)) / 100;
  return {
    dark, bg, bg2, ...ink, photo: s.photo,
    vars: {
      "--bg": bg, "--bg2": bg2 || bg, "--label": ink.label, "--label2": ink.label2,
      "--accent-ink": dark ? "#9BCCFF" : "#02458F",
      "--accent-soft": dark ? "rgba(50,145,255,.26)" : "rgba(50,145,255,.16)",
      "--fill": dark ? "rgba(255,255,255,.09)" : "rgba(0,0,0,.055)", "--fill2": dark ? "rgba(255,255,255,.16)" : "rgba(0,0,0,.1)",
      "--sep": dark ? "rgba(255,255,255,.13)" : "rgba(0,0,0,.11)", "--surface": dark ? "#2A2C31" : "#FFFFFF",
      "--paper": paper, "--paper-size": s.paper === "dots" ? "24px 24px" : "auto",
      // A photo sits under a veil of the page colour, so text on it reads like text on the page.
      "--veil": s.photo ? `${bg}${dark ? "C7" : "D1"}` : "transparent",
      "--font": FAMILY[s.font || "sans"], "--size": `${Math.round(17 * size * 10) / 10}px`, "--width": s.wide ? "1100px" : "760px",
    },
  };
}
export function mix(a: string, b: string, part: number) {
  const [x, y] = [hexRgb(a), hexRgb(b)];
  return `#${x.map((v, i) => Math.round(v * (1 - part) + y[i] * part).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}
