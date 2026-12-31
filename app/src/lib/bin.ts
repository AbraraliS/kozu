// Recycle bin and password history: pure helpers (tested). The vault keeps deleted items in a "bin" record
// for 30 days so they can be restored; secrets keep their old values when changed.
import type { Extra, Field } from "./cards";
import { formatMoney } from "./currency";
import { bankOf } from "./bills";

export const BIN_DAYS = 30;
/** Types that go to the bin when deleted (pending bank messages and settings do not). */
export const BINNABLE = ["account", "txn", "card", "note", "diary", "count", "recurring", "chat", "holding", "ipo", "bill"] as const;

export type BinItem = { id: string; of: string; rec: any; deletedAt: number };

export const binExpired = (b: Pick<BinItem, "deletedAt">, now = Date.now()) => now - b.deletedAt > BIN_DAYS * 86400000;

/** A short title for a bin row, whatever the item was. */
export function binTitle(b: BinItem) {
  const r = b.rec || {};
  const what: Record<string, string> = { account: "Page", txn: "Entry", card: "Wallet item", note: "Note", diary: "Diary", count: "Cash count", recurring: "Repeat", chat: "Chat", holding: "Investment", ipo: "IPO", bill: "Card bill", photo: "Photo" };
  const name = (b.of === "bill" ? `${bankOf(r.bank).name} ••${r.last4}` : "") || r.title || r.name || r.site || r.bank || r.note || r.category || (r.amount ? formatMoney(Number(r.amount)) : "") || r.date || "";
  return { kind: what[b.of] || b.of, name: String(name).slice(0, 60) };
}

export type PwOld = { key: string; label: string; value: string; at: number };
const KEEP = 10;

/** When a wallet item is saved, every secret that changed keeps its old value (newest first, 10 per field). */
export function withHistory(old: Record<string, any> | undefined, next: Record<string, any>, fields: Field[], now = Date.now()) {
  if (!old) return next;
  const hist: PwOld[] = [...(old.history || [])];
  const add = (key: string, label: string, was: unknown, is: unknown) => {
    const w = String(was ?? "");
    if (w && w !== String(is ?? "")) hist.unshift({ key, label, value: w, at: now });
  };
  for (const f of fields) if (f.secret) add(f.key, f.label, old[f.key], next[f.key]);
  const before: Extra[] = old.extra || [];
  const after: Extra[] = next.extra || [];
  for (const x of before) {
    if (!x.secret) continue;
    const now2 = after.find((y) => y.label === x.label);
    add(`x:${x.label}`, x.label, x.value, now2?.value);
  }
  const counts: Record<string, number> = {};
  const kept = hist.filter((h) => (counts[h.key] = (counts[h.key] || 0) + 1) <= KEEP);
  return kept.length ? { ...next, history: kept } : next;
}

// ---------- Password health (like Google Password Manager's checkup) ----------

/** Rough strength 0-4 from length and variety, with common patterns marked down. */
export function strength(pw: string) {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (pw.length >= 16) s++;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter((r) => r.test(pw)).length;
  if (kinds >= 3) s++;
  if (/^(password|qwerty|123456|admin|welcome|india|abc123|iloveyou)/i.test(pw) || /(.)\1{3,}/.test(pw) || /^\d+$/.test(pw)) s = Math.min(s, 1);
  return Math.min(4, s);
}

export type Health = { weak: string[]; reused: string[][]; old: string[] };
/** Weak, reused (same password on two or more items) and old (unchanged for over a year) logins. */
export function checkup(items: { id: string; password?: string; updatedAt?: number }[], now = Date.now()): Health {
  const withPw = items.filter((i) => i.password);
  const groups = new Map<string, string[]>();
  for (const i of withPw) groups.set(i.password!, [...(groups.get(i.password!) || []), i.id]);
  return {
    weak: withPw.filter((i) => strength(i.password!) <= 1).map((i) => i.id),
    reused: [...groups.values()].filter((g) => g.length > 1),
    old: withPw.filter((i) => i.updatedAt && now - i.updatedAt > 365 * 86400000).map((i) => i.id),
  };
}

// ---------- Import from Google Password Manager, Chrome, Bitwarden, 1Password, Firefox (CSV) ----------

/** RFC 4180 CSV: quotes, doubled quotes, commas and new lines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

/** Logins from a password export. Knows the column names of Google/Chrome (name,url,username,password,note),
 *  Bitwarden (name,login_uri,login_username,login_password,login_totp,notes), 1Password and Firefox. */
export function loginsFromCsv(text: string) {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  const h = head.map((x) => x.trim().toLowerCase());
  const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const iName = col("name", "title");
  const iUrl = col("url", "login_uri", "website", "origin");
  const iUser = col("username", "login_username", "user", "email");
  const iPw = col("password", "login_password");
  const iTotp = col("login_totp", "otpauth", "totp", "one-time password");
  const iNote = col("note", "notes", "extra");
  if (iPw < 0) return [];
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
  return rows
    .map((r) => {
      const url = iUrl >= 0 ? r[iUrl] || "" : "";
      return {
        cardType: "login",
        site: (iName >= 0 && r[iName]) || host(url) || "Login",
        url,
        username: iUser >= 0 ? r[iUser] || "" : "",
        password: r[iPw] || "",
        totp: iTotp >= 0 ? r[iTotp] || "" : "",
        note: iNote >= 0 ? r[iNote] || "" : "",
      };
    })
    .filter((x) => x.password || x.username);
}

// ---------- Password search, de-duplication and export ----------

type LoginLike = { id: string; site?: string; username?: string; url?: string; note?: string; usedAt?: number; updatedAt?: number };
const host = (u?: string) => String(u || "").toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];

/** Every word must match the site, link, username or note; site matches rank first, then most recently used. */
export function searchLogins<T extends LoginLike>(items: T[], q: string): T[] {
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const score = (i: T) => {
    const site = String(i.site || "").toLowerCase();
    const h = host(i.url);
    const hay = `${site} ${h} ${String(i.username || "").toLowerCase()} ${String(i.note || "").toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) return -1;
    let s = 0;
    for (const w of words) s += site.startsWith(w) || h.startsWith(w) ? 3 : site.includes(w) || h.includes(w) ? 2 : 1;
    return s;
  };
  if (!words.length) return [...items].sort((a, b) => (b.usedAt || b.updatedAt || 0) - (a.usedAt || a.updatedAt || 0));
  return items.map((i) => [i, score(i)] as const).filter(([, s]) => s >= 0).sort((a, b) => b[1] - a[1] || (b[0].usedAt || 0) - (a[0].usedAt || 0)).map(([i]) => i);
}

/** Same login already saved: same site (or link host) and same username. */
export function sameLogin(a: { site?: string; url?: string; username?: string }, b: { site?: string; url?: string; username?: string }) {
  const k = (x: typeof a) => `${host(x.url) || String(x.site || "").toLowerCase().trim()}|${String(x.username || "").toLowerCase().trim()}`;
  return k(a) === k(b);
}

/** CSV in the Google Password Manager layout (name,url,username,password,note), which most managers import. */
export function loginsToCsv(items: { site?: string; url?: string; username?: string; password?: string; note?: string }[]) {
  const esc = (v?: string) => (/[",\n\r]/.test(v || "") ? `"${String(v).replace(/"/g, '""')}"` : v || "");
  return ["name,url,username,password,note", ...items.map((i) => [i.site, i.url, i.username, i.password, i.note].map(esc).join(","))].join("\n");
}

/** Which bank or site a wallet item belongs to, so SBI's card, net banking and account sit together. */
export function groupKey(c: { bank?: string; site?: string; url?: string; service?: string; title?: string; insurer?: string; store?: string }) {
  const raw = c.bank || c.site || c.service || host(c.url) || c.insurer || c.store || c.title || "";
  const k = String(raw).toLowerCase().replace(/\b(bank|of india|ltd|limited|net ?banking|card|\.com|\.in|www\.)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  const first = k ? k.split(" ")[0].replace(/(.{3,})bank$/, "$1") : "";
  return first || "other";
}

/** The group an item is in: only one the owner made or picked ("" when none). Never guessed. */
export const groupOf = (c: Record<string, any>) => (c.group ? String(c.group).trim().toLowerCase() : "");
/** A readable name for a group key: the chosen spelling if any item has one, else short names in capitals (SBI, HDFC). */
export function groupLabel(key: string, items: Record<string, any>[]) {
  const chosen = items.find((c) => c.group && String(c.group).trim().toLowerCase() === key)?.group;
  if (chosen) return String(chosen).trim();
  if (!key || key === "other") return "Not in a group";
  return key.length <= 4 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1);
}
