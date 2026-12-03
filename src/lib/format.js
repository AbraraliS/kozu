import { create } from "zustand";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const inrShort = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

// Privacy mode hides amounts on screen (for when someone is looking over your shoulder).
export const usePrivacy = create((set) => ({
  hidden: localStorage.getItem("kosh.hide") === "1",
  toggle: () =>
    set((s) => {
      localStorage.setItem("kosh.hide", s.hidden ? "0" : "1");
      return { hidden: !s.hidden };
    }),
}));

export function money(v, { hidden = false, sign = false } = {}) {
  if (hidden) return "₹ ••••";
  const n = Number(v) || 0;
  const s = inr.format(Math.abs(n));
  if (n < 0) return `−${s}`;
  return sign && n > 0 ? `+${s}` : s;
}
export const short = (v) => `₹${inrShort.format(Number(v) || 0)}`;

export function niceDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  const t = new Date();
  const diff = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - d) / 864e5);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: d.getFullYear() === t.getFullYear() ? undefined : "numeric" });
}

export const monthLabel = (key) => (key === "all" ? "All time" : new Date(key + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" }));

export function timeAgo(ms) {
  if (!ms) return "never";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString("en-IN");
}

export function maskNumber(n, show = 4) {
  const d = String(n || "").replace(/\s+/g, "");
  if (!d) return "";
  return "•••• " + d.slice(-show);
}
export const groupCard = (n) => String(n || "").replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

export async function copyText(text) {
  await navigator.clipboard.writeText(String(text));
  // Clear the clipboard after 45 s if it still holds what we copied (best effort).
  setTimeout(async () => {
    try {
      if ((await navigator.clipboard.readText()) === String(text)) await navigator.clipboard.writeText("");
    } catch {}
  }, 45000);
}
