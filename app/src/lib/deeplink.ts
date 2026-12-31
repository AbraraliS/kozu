// Links from outside Kozu (kosh://..., notification taps) choose a screen and nothing else: only a short list
// of screens is accepted, and no query values are passed on, so another app cannot pre-fill a form, open a
// secret's edit screen or hand a screen made-up parameters. Pure, so it is tested (tests/deeplink.test.ts).

/** Screens another app may open with a kosh:// link: the home page, the bank-message inbox and the card bills. */
const SYSTEM = new Set(["", "inbox", "bills"]);
/** Screens Kozu's own notifications open: the above, plus a wallet item's an IPO's, a note's or a khata page (reminders). */
const CARD = /^(card|ipo|note|page)\/[A-Za-z0-9_-]{1,64}$/;

/** "kosh://inbox?x=1", "kosh:///inbox", "/inbox" -> "inbox" (no scheme, slashes, query or fragment), or null. */
function pathOf(url: string) {
  if (typeof url !== "string" || url.length > 2048) return null;
  let s = url.trim();
  const scheme = s.match(/^([a-z][a-z0-9+.-]*):/i);
  if (scheme) {
    // Only Kozu's own scheme (and the dev client's) carries a path; a link code "kosh:https://..." does not.
    if (!/^(kosh|exp\+kosh|dev\.criza\.kosh)$/i.test(scheme[1])) return null;
    s = s.slice(scheme[0].length);
    if (!s.startsWith("//")) return null;
    s = s.slice(2);
  }
  s = s.split(/[?#]/)[0];
  try {
    s = decodeURIComponent(s);
  } catch {
    return null;
  }
  s = s.replace(/^\/+|\/+$/g, "");
  if (s.includes("..") || s.includes("\\") || /[^\x21-\x7e]/.test(s)) return null;
  return s;
}

/** For expo-router's +native-intent: the route to open for a system link, or null to stay where we are. The
 *  app's first launch always gets a route (the home page when the link is not one we accept). */
export function safeSystemPath(url: string, initial: boolean): string | null {
  const p = pathOf(url);
  if (p !== null && SYSTEM.has(p)) return `/${p}`;
  return initial ? "/" : null;
}

/** For taps on Kozu's own notifications: the route, or null for anything else. */
export function safeNotificationRoute(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith("/")) return null;
  const p = pathOf(url);
  if (p === null) return null;
  return SYSTEM.has(p) || CARD.test(p) || p === "diary/today" || p === "invest" ? `/${p}` : null;
}
