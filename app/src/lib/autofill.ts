// Which saved logins fit the app or website asking to be filled. Android tells us the app's package
// (com.netflix.mediaclient) and, in a browser, the site (www.netflix.com). A login matches by its link, by an
// app or site it was filled into before (`apps`), or by its name appearing in the package or site.

export type Login = { id: string; cardType: string; site?: string; bank?: string; title?: string; url?: string; username?: string; password?: string; apps?: string[]; usedAt?: number };
export type FillAsk = { pkg?: string; domain?: string };

/** Browsers whose package says nothing about the site: match those by the site only. */
const BROWSERS = /^(com\.android\.chrome|com\.chrome\.|org\.mozilla\.|com\.brave\.|com\.microsoft\.emmx|com\.opera\.|com\.sec\.android\.app\.sbrowser|com\.duckduckgo\.|com\.vivaldi\.|com\.kiwibrowser\.|org\.chromium\.)/;
/** Words in packages and domains that say nothing about who it is. */
const NOISE = new Set(["com", "org", "net", "in", "co", "www", "app", "apps", "android", "mobile", "m", "login", "auth", "accounts", "account", "my", "online", "client", "mediaclient", "io", "dev", "the", "and", "bank", "gov", "nic"]);

/** "https://www.netflix.com/in/login" -> "netflix.com"; "netflix.com" stays. */
export function hostOf(s?: string) {
  if (!s) return "";
  const h = s.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#:]/)[0].replace(/^www\./, "").replace(/^m\./, "");
  return /\./.test(h) ? h : "";
}
/** The registrable part of a host, roughly: "accounts.google.co.in" -> "google". */
const brand = (host: string) => {
  const parts = host.split(".").filter((p) => !NOISE.has(p));
  return parts[parts.length - 1] || "";
};
const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !NOISE.has(w));
const nameOf = (l: Login) => l.site || l.bank || l.title || "";

/** Only a browser's word about the website counts. Any app can write a web address into its own screen, so a
 *  fake app could claim "onlinesbi.sbi" to be offered the bank login: from an app, only its package is used. */
export function safeAsk(ask: FillAsk): FillAsk {
  if (ask.pkg && !BROWSERS.test(ask.pkg)) return { pkg: ask.pkg };
  return ask;
}

/** Scores of 90 and up are sure: an app or site this login was filled into before, or the login's own site.
 *  Below that is only a name that looks alike (a fake "SBI Rewards" app would too), so it is asked first. */
export const SURE = 90;

/** How well a login fits (0 = not at all). */
export function fitScore(l: Login, ask0: FillAsk) {
  const ask = safeAsk(ask0);
  const domain = hostOf(ask.domain);
  const pkg = ask.pkg && !BROWSERS.test(ask.pkg) ? ask.pkg.toLowerCase() : "";
  const apps = (l.apps || []).map((a) => a.toLowerCase());
  if ((pkg && apps.includes(pkg)) || (domain && apps.includes(domain))) return 100;
  const host = hostOf(l.url) || hostOf(l.site);
  if (domain && host && (domain === host || domain.endsWith("." + host) || host.endsWith("." + domain))) return 90;
  if (domain && host && brand(domain) && brand(domain) === brand(host)) return 70;
  const words = tokens(nameOf(l));
  const where = [...(pkg ? pkg.split(".") : []), ...(domain ? domain.split(".") : [])].flatMap((p) => tokens(p));
  if (words.length && words.some((w) => where.some((x) => x === w || (w.length >= 4 && (x.startsWith(w) || w.startsWith(x)))))) return 50;
  return 0;
}

/** Sure fits first, then logins whose name only looks alike (filled after a check), then the rest for searching. */
export function rankLogins(list: Login[], ask: FillAsk) {
  const scored = list.map((l) => ({ l, s: fitScore(l, ask) }));
  const order = (a: { l: Login; s: number }, b: { l: Login; s: number }) => b.s - a.s || (b.l.usedAt || 0) - (a.l.usedAt || 0);
  const sure = scored.filter((x) => x.s >= SURE).sort(order).map((x) => x.l);
  const maybe = scored.filter((x) => x.s > 0 && x.s < SURE).sort(order).map((x) => x.l);
  const rest = scored.filter((x) => x.s === 0).map((x) => x.l).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  return { sure, maybe, fit: [...sure, ...maybe], rest };
}

/** A login that can be filled: something to type in (a password, or at least a username). */
export const fillable = (c: Record<string, any>) => (c.cardType === "login" || c.cardType === "netbank") && !!(c.password || c.username);

/** A name for a new login saved from an app or site: "netflix.com" -> "Netflix"; "com.zerodha.kite3" -> "Zerodha". */
export function nameFor(ask0: FillAsk) {
  const ask = safeAsk(ask0);
  const d = hostOf(ask.domain);
  if (/^\d+(\.\d+){3}$/.test(d)) return d; // an address like 192.168.1.1 has no name to show
  const b = d ? brand(d) : ask.pkg && !BROWSERS.test(ask.pkg) ? tokens(ask.pkg.split(".").slice(1).join(" "))[0] || "" : "";
  return b ? b.charAt(0).toUpperCase() + b.slice(1) : "";
}

/** Remember that this login was used for this app or site, so it is first next time. */
export const withApp = (apps: string[] | undefined, ask0: FillAsk) => {
  const ask = safeAsk(ask0);
  const key = hostOf(ask.domain) || (ask.pkg && !BROWSERS.test(ask.pkg) ? ask.pkg : "");
  return key && !(apps || []).includes(key) ? [...(apps || []), key].slice(-10) : apps;
};
