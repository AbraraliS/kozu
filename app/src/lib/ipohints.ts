// Allotment results found in the phone's own messages: "not allotted", a released mandate, shares credited to a
// demat, or the bank debit for an IPO. Only a suggestion: nothing is marked until the owner taps it. Pure and tested.
import type { Ipo, IpoApp } from "./ipo"; // types only: ipo.ts uses this file
import { isSensitiveSms } from "./sms";

export type IpoHint = { id: string; result: "yes" | "no"; shares?: number; /** The one application it can be about. */ app?: string; at: number };
type Msg = { _id: string; body: string; title?: string; date: number };

const DAY = 86400_000;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const num = (s?: string) => (s ? Number(s.replace(/,/g, "")) : undefined);

/** Shares put into a demat ("credited with 150 shares"): never money, so it must not become an entry. */
export const isShareCredit = (s: string) => /\b(cdsl|nsdl|demat|dp ?id|isin)\b/i.test(s) && /\bcredit(?:ed)?\b/i.test(s) && !/(?:rs\.?|inr|₹)\s*\d/i.test(s);

const NONE = /\b(?:not (?:been )?allott?ed|non[- ]?allotment|no (?:shares?|allotment)|zero shares|0 shares)\b/i;
const FREED = /\b(?:unblocked|released|revoked|un-?blocked|lien (?:is )?(?:removed|lifted))\b/i;
const YES = /\ballott?ed\b/i;
const APPLY = /\b(?:ipo|asba|mandate|public issue)\b/i;

/** What one message says, before it is matched to an IPO. */
export function readAllotment(text: string): { result: "yes" | "no"; shares?: number; amount?: number; via: "words" | "freed" | "credit" | "debit" } | null {
  const s = clean(text);
  if (!s || isSensitiveSms(s)) return null;
  const amount = num(s.match(/(?:rs\.?|inr|₹)\s*(\d[\d,]*(?:\.\d{1,2})?)/i)?.[1]);
  const shares = num(s.match(/\b(\d[\d,]*)\s*(?:equity\s+)?(?:shares?|sh\b|qty|units)/i)?.[1] || s.match(/\b(?:for|with|qty:?|quantity:?)\s+(\d[\d,]*)\s*[- ]\s*[A-Z]/i)?.[1]);
  if (NONE.test(s)) return { result: "no", amount, via: "words" };
  if (isShareCredit(s)) return shares ? { result: "yes", shares, via: "credit" } : null;
  if (YES.test(s) && shares && !/\b(?:if|will be|to be|once)\b[^.]*\ballott?ed\b/i.test(s)) return { result: "yes", shares, via: "words" };
  if (FREED.test(s) && APPLY.test(s) && amount) return { result: "no", amount, via: "freed" };
  if (/\bdebited\b/i.test(s) && APPLY.test(s) && amount && !/\bwill be\b/i.test(s)) return { result: "yes", amount, via: "debit" };
  return null;
}

const COMMON = new Set(["the", "india", "indian", "limited", "ltd", "private", "pvt", "industries", "technologies", "company", "and", "ipo", "sme", "shree", "shri", "sri", "new"]);
/** The company is named in the message by its own first telling word. */
const named = (ipo: string, s: string) => {
  const word = ipo.toLowerCase().split(/[^a-z0-9]+/).find((w) => w.length > 2 && !COMMON.has(w));
  return !!word && new RegExp(`(?:^|[^a-z0-9])${word}(?:[^a-z0-9]|$)`, "i").test(s);
};
const cost = (i: Ipo, lots: number) => Math.round(i.price * i.lot * lots * 100) / 100;

/** New suggestions for IPOs still waiting. */
export function findHints(ipos: Ipo[], list: Msg[]): { ipo: string; hint: IpoHint }[] {
  const out: { ipo: string; hint: IpoHint }[] = [];
  for (const m of list) {
    const text = clean(`${m.title ? m.title + ". " : ""}${m.body || ""}`);
    const r = readAllotment(text);
    if (!r) continue;
    // Which IPOs can this be about: one still waiting, applied for before this message and not long ago.
    const open = ipos.filter((i) => i.apps.some((a) => !a.result && Date.parse(a.on) <= m.date + DAY && m.date - Date.parse(a.on) < 45 * DAY) && !(i.hintsDone || []).includes(m._id));
    const fits = (i: Ipo, a: IpoApp) => {
      if (a.result) return false;
      if (r.via === "credit" && !a.mine) return false; // the depository writes to the demat's owner
      if (r.via === "freed" || r.via === "debit") {
        if (a.route !== "block") return false;
        if (r.via === "freed") return r.amount === cost(i, a.lots);
        return Array.from({ length: a.lots }, (_, k) => cost(i, k + 1)).includes(r.amount!);
      }
      return !r.shares || (r.shares % i.lot === 0 && r.shares <= i.lot * a.lots);
    };
    let hit = open.filter((i) => named(i.name, text) && i.apps.some((a) => fits(i, a)));
    // A bank rarely names the company: the exact amount is enough when only one IPO has it.
    if (!hit.length && r.amount && (r.via === "freed" || r.via === "debit")) hit = open.filter((i) => i.apps.some((a) => fits(i, a)));
    if (hit.length !== 1) continue;
    const i = hit[0];
    const apps = i.apps.filter((a) => fits(i, a));
    const shares = r.result === "yes" ? r.shares || Math.round(r.amount! / i.price) : undefined;
    out.push({ ipo: i.id, hint: { id: m._id, result: r.result, shares, app: apps.length === 1 ? apps[0].id : undefined, at: m.date } });
  }
  return out;
}

/** Hints that still matter: the application they fit is not decided yet, newest word per application. */
export function liveHints(i: Ipo): IpoHint[] {
  const waiting = i.apps.filter((a) => !a.result);
  const seen = new Set<string>();
  return [...(i.hints || [])].sort((a, b) => b.at - a.at).filter((h) => {
    if (!waiting.length || (i.hintsDone || []).includes(h.id) || (h.app && !waiting.some((a) => a.id === h.app))) return false;
    const key = h.app || `any:${h.result}`;
    return !seen.has(key) && !!seen.add(key);
  });
}
/** Put one away, used or not. */
export const dropHint = (i: Ipo, id: string): Ipo => ({ ...i, hints: (i.hints || []).filter((h) => h.id !== id), hintsDone: [...(i.hintsDone || []), id].slice(-60) });

// The registrars' own allotment pages (each opened and checked on 22 Dec 2026). The PAN is typed there, never in Kozu.
export const REGISTRARS = [
  { id: "mufg", name: "MUFG Intime (Link Intime)", url: "https://in.mpms.mufg.com/Initial_Offer/public-issues.html" },
  { id: "kfin", name: "KFintech", url: "https://ipostatus.kfintech.com/" },
  { id: "cameo", name: "Cameo", url: "https://ipo.cameoindia.com/" },
  { id: "skyline", name: "Skyline", url: "https://www.skylinerta.com/ipo.php" },
  { id: "maashitla", name: "Maashitla", url: "https://maashitla.com/allotment-status/public-issues" },
  { id: "purva", name: "Purva Sharegistry", url: "https://www.purvashare.com/investor-service/ipo-query" },
  { id: "bse", name: "BSE (any other)", url: "https://www.bseindia.com/investors/appli_check.aspx" },
] as const;
