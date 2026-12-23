// Writes the home-screen widgets: layouts (classic, clear with white writing, clear with dark), their provider files and
// the preview pictures launchers show in the widget list: node scripts/widgets.mjs
// What each part opens is in Widgets.kt; names and colours are in res/values/kozu_widget.xml.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const RES = fileURLToPath(new URL("../modules/kosh-widget/android/src/main/res/", import.meta.url));
const put = (f, s) => { const p = RES + f; mkdirSync(p.replace(/[^/\\]+$/, ""), { recursive: true }); writeFileSync(p, s); };
const NS = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const HEAD = '<?xml version="1.0" encoding="utf-8"?>\n<!-- Made by scripts/widgets.mjs -->\n';

// Each choice: words, icon and, in Classic, its own colour (the same as in the app).
const DO = {
  speak: ["mic", "#3291FF", "Speak"], write: ["pen", "#B8862B", "Write"], scan: ["scan", "#1F9D55", "Scan"], note: ["doc", "#E07B1A", "Note"],
  khata: ["khata", "#3E6AE1", "Khata"], wallet: ["wallet", "#2F9E6B", "Wallet"], notes: ["doc", "#B8862B", "Notes"], invest: ["chart", "#8E4FE0", "Invest"],
};
const LOOKS = {
  "": { bg: "kozu_w_classic", ink: "@color/kozu_w_ink", ink2: "@color/kozu_w_ink2", red: "@color/kozu_w_red", shade: "" },
  _clear: { bg: "kozu_w_glass", ink: "#FFFFFFFF", ink2: "#D9FFFFFF", red: "#FFFFFFFF", clear: true, shade: 'android:shadowColor="#59000000" android:shadowRadius="3" android:shadowDy="1" ' },
  _clear_dark: { bg: "kozu_w_glass_dark", ink: "#FF16171C", ink2: "#D916171C", red: "#FF16171C", clear: true, dark: true, shade: "" },
};
const icon = (L, name, id, size = 44) => {
  const [src, , ] = DO[name] || [name];
  const paint = L.clear ? `android:tint="${L.ink}" android:background="@drawable/kozu_w_drop${L.dark ? "_dark" : ""}"` : `android:tint="#FFFFFFFF" android:background="@drawable/kozu_w_c_${name}"`;
  return `<ImageView ${id ? `android:id="@+id/${id}" ` : ""}android:layout_width="${size}dp" android:layout_height="${size}dp" android:padding="${Math.round(size * 0.25)}dp" android:src="@drawable/kozu_w_${src}" ${paint} ${id ? `android:contentDescription="@string/kozu_w_${name}"` : 'android:importantForAccessibility="no"'} />`;
};
const text = (L, s, size, { ink = L.ink, bold, clock, more = "" } = {}) =>
  `<${clock ? "TextClock" : "TextView"} ${L.shade}android:layout_width="wrap_content" android:layout_height="wrap_content" ${clock ? `android:format12Hour="${s}" android:format24Hour="${s}"` : `android:text="@string/${s}"`} android:textColor="${ink}" android:textSize="${size}sp" android:maxLines="1" android:includeFontPadding="false" ${bold ? 'android:fontFamily="sans-serif-medium" ' : ""}${more}/>`;
const box = (tag, attrs, kids) => `<LinearLayout ${tag ? `android:id="@+id/${tag}" android:background="@drawable/kozu_w_touch" ` : ""}${attrs}>\n${kids.join("\n")}\n</LinearLayout>`;
const W1 = 'android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1"', H1 = 'android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1"';
const COL = 'android:orientation="vertical" android:gravity="center"', ROW = 'android:orientation="horizontal" android:gravity="center_vertical"';
const cell = (L, name, i) => box(`kozu_t${i}`, `${W1} ${COL} android:contentDescription="@string/kozu_w_${name}"`, [icon(L, name), text(L, `kozu_w_${name}`, 12, { more: 'android:layout_marginTop="4dp" ' })]);
/** Today: the weekday over a large date. The phone's own clock keeps it right. */
const day = (L, big) => [text(L, "EEEE", big ? 13 : 12, { clock: true, bold: true, ink: L.red }), text(L, "d", big, { clock: true, bold: true })];
const root = (L, attrs, kids) => `${HEAD}<LinearLayout ${NS} android:id="@android:id/background" android:layout_width="match_parent" android:layout_height="match_parent" android:background="@drawable/${L.bg}" android:clipToOutline="true" android:theme="@android:style/Theme.DeviceDefault.DayNight" ${attrs}>\n${kids.join("\n")}\n</LinearLayout>\n`;
const pad = (h, v = h) => `android:paddingHorizontal="${h}dp" android:paddingVertical="${v}dp"`;
const ask = (L, id, at) => box(id, `${at} ${ROW} android:contentDescription="@string/kozu_w_ask"`, [
  `<ImageView android:layout_width="24dp" android:layout_height="24dp" android:layout_marginStart="10dp" android:src="@drawable/kozu_w_ask" android:tint="${L.clear ? L.ink : "@color/kozu_w_gold"}" android:importantForAccessibility="no" />`,
  text(L, "kozu_w_ask", 16, { ink: L.ink2, more: 'android:layout_marginStart="10dp" ' })]);

const four = (names) => (L) => root(L, `android:orientation="horizontal" android:gravity="center" ${pad(8, 4)}`, names.map((n, i) => cell(L, n, i)));
const WIDGETS = {
  bar: { cells: [4, 1], min: [250, 40], draw: four(["speak", "write", "scan", "note"]) },
  places: { cells: [4, 1], min: [250, 40], draw: four(["khata", "wallet", "notes", "invest"]) },
  ask: { cells: [4, 1], min: [180, 40], draw: (L) => root(L, `${ROW} ${pad(8, 4)}`, [ask(L, "kozu_t0", W1), icon(L, "speak", "kozu_c1")]) },
  day: { cells: [4, 1], min: [180, 40], draw: (L) => root(L, `${ROW} ${pad(8, 4)}`, [
    box("kozu_t0", `${W1} ${ROW} android:contentDescription="@string/kozu_w_diary"`, [
      text(L, "d", 34, { clock: true, bold: true, more: 'android:layout_marginStart="12dp" ' }),
      `<LinearLayout android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="12dp" android:orientation="vertical">\n${text(L, "EEEE", 13, { clock: true, bold: true, ink: L.red })}\n${text(L, "kozu_w_diary", 15, { ink: L.ink2, more: 'android:layout_marginTop="2dp" ' })}\n</LinearLayout>`]),
    icon(L, "speak", "kozu_c1")]) },
  square: { cells: [2, 2], min: [110, 110], draw: (L) => root(L, `android:orientation="vertical" android:gravity="center" ${pad(8)}`, [["speak", "write"], ["scan", "note"]].map((r, k) => box("", `${H1} android:orientation="horizontal"`, r.map((n, i) => cell(L, n, k * 2 + i))))) },
  date: { cells: [2, 2], min: [110, 110], draw: (L) => root(L, `android:orientation="vertical" ${pad(8)}`, [
    box("kozu_t0", `${H1} android:orientation="vertical" android:gravity="center_vertical" android:paddingStart="8dp" android:contentDescription="@string/kozu_w_diary"`, day(L, 48)),
    `<LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:paddingStart="8dp" ${ROW}>\n<TextView ${L.shade}android:layout_width="0dp" android:layout_height="wrap_content" android:layout_weight="1" android:text="@string/kozu_w_diary" android:textColor="${L.ink2}" android:textSize="13sp" android:maxLines="2" />\n${icon(L, "speak", "kozu_c1", 40)}\n</LinearLayout>`]) },
  home: { cells: [4, 2], min: [250, 110], draw: (L) => root(L, `android:orientation="vertical" ${pad(8)}`, [
    box("", `${H1} ${ROW}`, [
      box("kozu_t4", `android:layout_width="wrap_content" android:layout_height="match_parent" android:orientation="vertical" android:gravity="center_vertical" android:paddingHorizontal="12dp" android:contentDescription="@string/kozu_w_diary"`, day(L, 34)),
      `<FrameLayout ${W1} android:layout_marginStart="4dp">\n<LinearLayout android:id="@+id/kozu_t5" android:layout_width="match_parent" android:layout_height="48dp" android:layout_gravity="center" android:background="@drawable/kozu_w_${L.clear ? `drop${L.dark ? "_dark" : ""}` : "well"}" ${ROW} android:contentDescription="@string/kozu_w_ask">\n${ask(L, "", 'android:layout_width="match_parent" android:layout_height="match_parent"')}\n</LinearLayout>\n</FrameLayout>`]),
    box("", `${H1} android:orientation="horizontal"`, ["speak", "write", "scan", "note"].map((n, i) => cell(L, n, i)))]) },
  voice: { cells: [1, 1], min: [40, 40], draw: (L) => root(L, `android:orientation="vertical" android:gravity="center"`, [`<FrameLayout android:id="@+id/kozu_t0" android:layout_width="match_parent" android:layout_height="match_parent" android:background="@drawable/kozu_w_touch" android:contentDescription="@string/kozu_widget_voice">\n${icon(L, "speak").replace("<ImageView ", '<ImageView android:layout_gravity="center" ')}\n</FrameLayout>`]) },
};

for (const [k, w] of Object.entries(WIDGETS)) {
  for (const [suffix, L] of Object.entries(LOOKS)) put(`layout/kozu_widget_${k}${suffix}.xml`, w.draw(L));
  put(`xml/kozu_widget_${k}.xml`, `${HEAD}<appwidget-provider ${NS}
  android:minWidth="${w.min[0]}dp" android:minHeight="${w.min[1]}dp" android:minResizeWidth="${Math.min(110, w.min[0])}dp" android:minResizeHeight="40dp" android:targetCellWidth="${w.cells[0]}" android:targetCellHeight="${w.cells[1]}"
  android:updatePeriodMillis="0" android:initialLayout="@layout/kozu_widget_${k}" android:previewLayout="@layout/kozu_widget_${k}" android:previewImage="@drawable/kozu_p_${k}"
  android:description="@string/kozu_widget_${k}_info" android:resizeMode="horizontal|vertical" android:widgetCategory="home_screen" />\n`);
}
const shape = (fill, r, stroke = "") => `${HEAD}<shape ${NS} android:shape="rectangle">${fill ? `<solid android:color="${fill}" />` : ""}${stroke ? `<stroke android:width="1dp" android:color="${stroke}" />` : ""}<corners android:radius="${r}dp" /></shape>\n`;
for (const [k, [, c]] of Object.entries(DO)) put(`drawable/kozu_w_c_${k}.xml`, shape(c, 16));
// Clear glass: no fill of its own, only a fine edge.
put("drawable/kozu_w_glass.xml", shape("", 28, "#66FFFFFF"));
put("drawable/kozu_w_glass_dark.xml", shape("", 28, "#59000000"));
put("drawable/kozu_w_drop.xml", shape("", 16, "#40FFFFFF"));
put("drawable/kozu_w_drop_dark.xml", shape("", 16, "#33000000"));
put("drawable/kozu_w_well.xml", shape("@color/kozu_w_well", 24));
put("drawable/kozu_w_touch.xml", `${HEAD}<ripple ${NS} android:color="#33808080"><item android:id="@android:id/mask"><shape android:shape="rectangle"><solid android:color="#FFFFFFFF" /><corners android:radius="22dp" /></shape></item></ripple>\n`);

// ---- Preview pictures: the same widgets in Classic, drawn from the same icon files.
const paths = (name) => [...readFileSync(`${RES}drawable/kozu_w_${name}.xml`, "utf8").matchAll(/pathData="([^"]+)"/g)].map((m) => m[1]);
const glyph = (name, x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s / 24})" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths(name).map((d) => `<path d="${d}"/>`).join("")}</g>`;
const say = (s, x, y, size, c, { w = 400, mid } = {}) => `<text x="${x}" y="${y}" font-family="Roboto, Segoe UI, Arial" font-size="${size}" font-weight="${w}" fill="${c}"${mid ? ' text-anchor="middle"' : ""}>${s}</text>`;
const pill = (name, x, y, s = 44) => { const [src, c] = DO[name]; return `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="16" fill="${c}"/>${glyph(src, x + s * 0.25, y + s * 0.25, s / 2, "#fff")}`; };
const INK = "#1D1D1F", INK2 = "#6B6B70", RED = "#E5383B";
const cells = (names, w, y, x0 = 8) => names.map((n, i) => { const cw = (w - x0 * 2) / names.length, cx = x0 + cw * (i + 0.5); return pill(n, cx - 22, y) + say(DO[n][2], cx, y + 60, 12, INK, { mid: true }); }).join("");
const asking = (x, y) => glyph("ask", x, y - 12, 24, "#9A6D14") + say("Ask Kozu AI", x + 34, y + 5.5, 16, INK2);
const PREVIEW = {
  bar: [320, 84, cells(["speak", "write", "scan", "note"], 320, 9)],
  places: [320, 84, cells(["khata", "wallet", "notes", "invest"], 320, 9)],
  ask: [320, 72, asking(20, 36) + pill("speak", 266, 14)],
  day: [320, 72, say("23", 20, 48, 34, INK, { w: 500 }) + say("Wednesday", 74, 33, 13, RED, { w: 500 }) + say("Write your day", 74, 52, 15, INK2) + pill("speak", 266, 14)],
  square: [164, 172, cells(["speak", "write"], 164, 16) + cells(["scan", "note"], 164, 94)],
  date: [164, 172, say("Wednesday", 18, 38, 13, RED, { w: 500 }) + say("23", 16, 86, 48, INK, { w: 500 }) + say("Write", 18, 137, 13, INK2) + say("your day", 18, 153, 13, INK2) + pill("speak", 114, 122, 40)],
  home: [320, 172, say("Wednesday", 20, 36, 12, RED, { w: 500 }) + say("23", 19, 68, 34, INK, { w: 500 }) + `<rect x="104" y="22" width="204" height="48" rx="24" fill="#F0F0F1"/>` + asking(116, 46) + cells(["speak", "write", "scan", "note"], 320, 94)],
  voice: [76, 76, pill("speak", 16, 16)],
};
mkdirSync(`${RES}drawable-xxhdpi`, { recursive: true });
await Promise.all(Object.entries(PREVIEW).map(([k, [w, h, body]]) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * 3}" height="${h * 3}" viewBox="0 0 ${w} ${h}"><rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="28" fill="#fff" stroke="#000" stroke-opacity=".08"/>${body}</svg>`))
  .png({ compressionLevel: 9, palette: true }).toFile(`${RES}drawable-xxhdpi/kozu_p_${k}.png`)));
