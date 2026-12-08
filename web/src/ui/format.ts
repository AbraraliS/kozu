// Numbers and dates the way the phone shows them (en-IN grouping).
let currency = "INR";
export const setCurrency = (c?: string) => (currency = c && /^[A-Z]{3}$/.test(c) ? c : "INR");

export function money(n: number, opts: { sign?: boolean; decimals?: boolean } = {}) {
  const v = Number(n) || 0;
  const s = new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: opts.decimals ? 2 : Math.abs(v) % 1 ? 2 : 0 }).format(Math.abs(v));
  if (v < 0) return `−${s}`;
  return opts.sign && v > 0 ? `+${s}` : s;
}

export function dayLabel(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date();
  const diff = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - date.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", ...(y !== today.getFullYear() ? { year: "numeric" } : {}) });
}

export function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

export const when = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
