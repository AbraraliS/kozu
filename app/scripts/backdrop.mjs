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

// The art on wallet cards: flat shapes, one shade off the card's own colour (white here; the app tints it). As pictures
// they cost nothing while cards move. ui/WalletCard.tsx picks one by the kind of card.
const CW = 860, CH = 542;
const card = (body, file) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${CW}" height="${CH}">${body}</svg>`)).png({ compressionLevel: 9, palette: true, colours: 32 }).toFile(at(file));
const disc = (x, y, r, o) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" fill-opacity="${o}"/>`;
const sweep = (y, h, o) => `<path d="M0 ${y}C${CW * 0.3} ${y - h} ${CW * 0.6} ${y + h * 0.7} ${CW} ${y - h * 0.8}V${CH}H0Z" fill="#fff" fill-opacity="${o}"/>`;
const guilloche = Array.from({ length: 9 }, (_, k) => `<path d="${path(Array.from({ length: 181 }, (_, i) => { const th = (i / 180) * Math.PI * 2, q = 168 + 58 * Math.sin(th * 6 + k * 0.35); return [CW * 0.8 + q * Math.cos(th), CH * 0.52 + q * Math.sin(th)]; }))}Z" fill="none" stroke="#fff" stroke-width="1.6" stroke-opacity=".6"/>`).join("");
await Promise.all([
  card(disc(CW * 0.86, CH * 0.06, 400, 0.45) + disc(CW * 0.98, CH * 0.02, 250, 0.55), "../assets/card-discs.png"), // payment
  card(guilloche, "../assets/card-seal.png"), // IDs: the rosette of a certificate
  card(sweep(CH * 0.62, 90, 0.45) + sweep(CH * 0.82, 70, 0.55), "../assets/card-sweep.png"), // everything else
]);

// Bank cards: fine engraved lines, as on banknotes. Six drawings; a card's bank and last digits pick one, so each card
// keeps its own (lib/cards artOf). Lines only: they sit on the card's flat colour, one shade off.
const line = (pts, o, w = 1.6) => `<path d="${path(pts)}" fill="none" stroke="#fff" stroke-width="${w}" stroke-opacity="${o.toFixed(2)}"/>`;
const steps = (n, f) => Array.from({ length: n }, (_, i) => f(i, i / (n - 1)));
const engraved = {
  // A current: lines that draw together on the right.
  tide: steps(46, (i, u) => line(steps(87, (k, v) => [v * CW, -60 + i * 15 + (60 + 40 * u) * Math.sin(v * 4.2 + u * 2.4) * v + 18 * Math.sin(v * 9 - i * 0.12)]), 0.35 + 0.5 * u)),
  // Rings from beyond the corner, each a little off the last.
  rings: steps(34, (i, u) => line(steps(161, (k, v) => { const a = v * Math.PI * 2, r = 70 + i * 19; return [CW * 0.98 + r * Math.cos(a) * 1.1 - i * 4, CH * 0.02 + r * Math.sin(a) + i * 2]; }), 0.9 - 0.6 * u)),
  // Two fans of rays crossing: the moire of a security print.
  rays: [...steps(40, (i, u) => line([[CW * 1.05, -40], [CW * (1.05 - 1.5 * Math.sin(u * 1.5)), -40 + CH * 2.2 * Math.cos(u * 1.5)]], 0.5)), ...steps(40, (i, u) => line([[CW * 1.05, CH + 40], [CW * (1.05 - 1.5 * Math.sin(u * 1.5)), CH + 40 - CH * 2.2 * Math.cos(u * 1.5)]], 0.5))],
  // A rosette, turned by a compass.
  rose: steps(24, (i, u) => line(steps(361, (k, v) => { const a = v * Math.PI * 2, r = (44 + i * 17) * (1 + 0.13 * Math.sin(a * 10 + i * 0.3)); return [CW * 0.8 + r * Math.cos(a), CH * 0.42 + r * Math.sin(a)]; }), 0.9 - 0.55 * u)),
  // Hills: one line above the other, high where they meet.
  hills: steps(30, (i, u) => line(steps(120, (k, v) => { const x = v * CW, bump = (c, w, h) => h * Math.exp(-(((x - c) / w) ** 2)); return [x, 150 + i * 14 - bump(CW * 0.72, 130, 150 * (1 - u * 0.55)) - bump(CW * 0.4, 90, 70 * u) - bump(CW * 0.95, 70, 90 * (1 - u))]; }), 0.4 + 0.45 * u)),
  // A weave of long diagonals.
  weave: [...steps(48, (i) => line(steps(60, (k, v) => [i * 26 - 340 + v * 420, v * CH + 0]).map(([x, y]) => [x + 16 * Math.sin(y / 60 + i * 0.5), y]), 0.42)), ...steps(48, (i) => line(steps(60, (k, v) => [i * 26 + 40 - v * 420, v * CH]).map(([x, y]) => [x + 16 * Math.sin(y / 60 - i * 0.5), y]), 0.42))],
};
await Promise.all(Object.entries(engraved).map(([name, d]) => card(d.join(""), `../assets/card-${name}.png`)));
