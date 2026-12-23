// Draws the Kozu mark once and writes every icon from it: node scripts/logo.mjs
// A gold coin split by a Z, on ink: my share (the lighter half) and their share (the deeper one). Keep the numbers in
// step with src/ui/Logo.tsx and web/src/ui/Logo.tsx.
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const HALF_A = "0,0 100,0 100,63 37,63 63,37 0,37", HALF_B = "0,37 63,37 37,63 100,63 100,100 0,100";
const CUT = "M8 37 H63 L37 63 H92", S = 1.8;

/** tile: "round" (the app's own corner), "full" (the launcher cuts it) or none; k: size of the coin; tiny: fewer details, wider cut. */
export function mark({ tile = "round", k = 1, tiny = false, mono = false } = {}) {
  const w = tiny ? 7.4 : 5.6;
  const half = (id, clip, dx, dy) => `<g transform="translate(${dx} ${dy})"><g clip-path="url(#${clip})">${mono
    ? `<circle cx="50" cy="50" r="33" fill="#fff"/>`
    : `<circle cx="50" cy="50" r="33" fill="${id}"/>${tiny ? "" : `<circle cx="50" cy="50" r="28.4" fill="none" stroke="#6B470C" stroke-opacity=".34" stroke-width=".8"/><circle cx="50" cy="50" r="27.7" fill="none" stroke="#FFF6D8" stroke-opacity=".38" stroke-width=".6"/>`}<circle cx="50" cy="50" r="32.6" fill="none" stroke="#FFF1C4" stroke-opacity=".4" stroke-width=".9"/>`}</g></g>`;
  const ink = tile ? `<rect width="100" height="100" rx="${tile === "round" ? 28 : 0}" fill="#17161B"/>${tile === "round" ? `<rect x=".5" y=".5" width="99" height="99" rx="27.5" fill="none" stroke="#fff" stroke-opacity=".14"/>` : ""}` : "";
  // Without a tile the cut has to be a real gap, so it is masked away.
  const body = `<g mask="url(#gap)">${half("#F2C968", "a", S, -S)}${half("#C8922F", "b", -S, S)}${mono ? "" : `<path clip-path="url(#coin)" d="${CUT}" stroke="#FFF3CC" stroke-opacity=".62" stroke-width="${w + 1}" stroke-linejoin="round" fill="none"/>`}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>
<clipPath id="a"><polygon points="${HALF_A}"/></clipPath><clipPath id="b"><polygon points="${HALF_B}"/></clipPath><clipPath id="coin"><circle cx="50" cy="50" r="33"/></clipPath>
<mask id="gap" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="#fff"/><path d="${CUT}" stroke="#000" stroke-width="${w}" stroke-linejoin="round" fill="none"/></mask>
</defs>${ink}<g transform="translate(${50 - 50 * k} ${50 - 50 * k}) scale(${k})">${body}</g></svg>`;
}

const png = (svg, size, file) => sharp(Buffer.from(svg), { density: (72 * size) / 100 * 1 }).resize(size, size).png().toFile(at(file));
const bg = mark({ tile: "full", k: 0 });
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await Promise.all([
    png(mark({ tile: "full", k: 1.06 }), 1024, "../assets/icon.png"),
    // Android shows the middle two thirds of these, so the coin is drawn smaller.
    png(mark({ tile: null, k: 0.78 }), 1024, "../assets/android-icon-foreground.png"),
    png(mark({ tile: null, k: 0.78, mono: true }), 1024, "../assets/android-icon-monochrome.png"),
    png(bg, 1024, "../assets/android-icon-background.png"),
    png(mark(), 512, "../assets/splash-icon.png"),
    png(mark({ tiny: true }), 64, "../assets/favicon.png"),
    writeFile(at("../../web/public/favicon.svg"), mark({ tiny: true }).replace(/\n/g, "")),
  ]);
}
