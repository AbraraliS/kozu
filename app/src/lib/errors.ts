// Turn any thrown thing into a short message a person can read. Kozu's own errors are already
// written for people ("Wrong invite code"); raw ones from fetch, native modules or JSON are not.

const NETWORK = /network request failed|failed to fetch|networkerror|unable to resolve host|enotfound|econnrefused|econnreset|no address associated|internet connection appears to be offline|socket hang ?up/i;
const TIMEOUT = /timed? ?out|timeout|aborted|abort ?error/i;
// Signs of a message meant for developers: stack lines, type errors, JSON, status dumps, file paths.
const TECH = /\bat [\w$.<>]+ \(|undefined is not|is not a function|cannot read propert|null is not|unexpected token|json parse|syntaxerror|typeerror|referenceerror|rangeerror|\bE_[A-Z_]+\b|\bERR_[A-Z_]+|java\.|kotlin\.|exception|[{}[\]]{2}|\.tsx?:\d|\.kt:\d|^\s*\{/i;

const STATUS: Record<number, string> = {
  401: "The key or password was not accepted.",
  403: "Not allowed. Check the key or invite code.",
  404: "The server could not find that.",
  429: "Too many tries. Wait a minute and try again.",
};

/** A short, friendly message for an error, or `fallback` when the error text is technical or empty. */
export function friendlyError(e: unknown, fallback = "Something went wrong. Try again."): string {
  if ((e as any)?.name === "AbortError") return "It took too long. Try again.";
  const raw = typeof e === "string" ? e : (e as any)?.message;
  const msg = typeof raw === "string" ? raw.trim() : "";
  if (!msg) return fallback;
  if (NETWORK.test(msg)) return "No internet. Check the connection and try again.";
  if (TIMEOUT.test(msg)) return "It took too long. Try again.";
  const code = Number((e as any)?.status) || Number(msg.match(/\b(401|403|404|429)\b/)?.[1]);
  if (STATUS[code]) return STATUS[code];
  if (/\b5\d\d\b/.test(msg) && /server|status|http/i.test(msg)) return "The server had a problem. Try again later.";
  if (TECH.test(msg) || msg.length > 120 || msg.includes("\n")) return fallback;
  return msg;
}
