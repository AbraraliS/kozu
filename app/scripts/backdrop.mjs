// Draws the two line backdrops once: node scripts/backdrop.mjs
// Fine white lines on nothing; the app tints them (src/ui/Page.tsx). One small picture shared by every screen costs
// far less than drawing the lines on each, and gives clear glass something to bend.
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const W = 720, H = 1600;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const path = (pts) => "M" + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L");
const save = (d, file) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g fill="none" stroke="#fff" stroke-width="1.5">${d.join("")}</g></svg>`)).png({ compressionLevel: 9, palette: true, colours: 16 }).toFile(at(file));

/** Water: rings from two drops, one top right and one bottom left, each a little uneven and fading with distance. */
const water = [];
for (const [cx, cy, n, turn] of [[W * 0.9, H * 0.16, 26, 0.4], [W * 0.06, H * 0.8, 24, 2.1]])
  for (let i = 1; i <= n; i++) {
    const r = 16 + i * 15 + i * i * 0.62, a = Math.max(0, 1 - i / (n + 1));
    const pts = Array.from({ length: 181 }, (_, k) => { const th = (k / 180) * Math.PI * 2; const q = r * (1 + 0.035 * Math.sin(th * 3 + turn + i * 0.13) + 0.02 * Math.sin(th * 5 - i * 0.21)); return [cx + q * Math.cos(th), cy + q * Math.sin(th)]; });
    water.push(`<path d="${path(pts)}Z" stroke-opacity="${(0.25 + a * 0.75).toFixed(2)}"/>`);
  }

/** Waves: one current running across the screen, its lines drawing together and apart. */
const waves = [];
for (let i = -6; i < 74; i++)
  waves.push(`<path d="${path(Array.from({ length: 73 }, (_, k) => { const x = k * 10; return [x, i * 23 + 46 * Math.sin(x / 170 + i * 0.085) + 20 * Math.sin(x / 74 - i * 0.16)]; }))}" stroke-opacity="${(0.55 + 0.45 * Math.sin(i * 0.24)).toFixed(2)}"/>`);

await Promise.all([save(water, "../assets/backdrop-water.png"), save(waves, "../assets/backdrop-waves.png")]);
