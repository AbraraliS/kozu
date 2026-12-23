// Money in any currency. The home currency (Settings.currency, default INR) is what every total shows in;
// a page can keep its own currency, and its balance joins totals through Settings.rates
// (home units per 1 foreign unit). Pure: the screens set the home currency and rates from settings,
// like custom categories, so call sites that only pass a number keep working.

export type Currency = { code: string; symbol: string; name: string; decimals: number; regions?: string };

/** Common world currencies (ISO 4217). `regions`: ISO 3166 country codes that use it, for the first-run guess. */
export const CURRENCIES: Currency[] = [
  { code: "INR", symbol: "₹", name: "Indian rupee", decimals: 2, regions: "IN BT" },
  { code: "USD", symbol: "$", name: "US dollar", decimals: 2, regions: "US PR EC SV PA TL ZW GU VI AS MH FM PW" },
  { code: "EUR", symbol: "€", name: "Euro", decimals: 2, regions: "DE FR IT ES PT NL BE AT IE FI GR LU SK SI EE LV LT MT CY HR AD MC SM VA ME XK" },
  { code: "GBP", symbol: "£", name: "British pound", decimals: 2, regions: "GB IM JE GG" },
  { code: "AED", symbol: "AED", name: "UAE dirham", decimals: 2, regions: "AE" },
  { code: "SAR", symbol: "SAR", name: "Saudi riyal", decimals: 2, regions: "SA" },
  { code: "QAR", symbol: "QAR", name: "Qatari riyal", decimals: 2, regions: "QA" },
  { code: "KWD", symbol: "KWD", name: "Kuwaiti dinar", decimals: 3, regions: "KW" },
  { code: "OMR", symbol: "OMR", name: "Omani rial", decimals: 3, regions: "OM" },
  { code: "BHD", symbol: "BHD", name: "Bahraini dinar", decimals: 3, regions: "BH" },
  { code: "PKR", symbol: "Rs", name: "Pakistani rupee", decimals: 2, regions: "PK" },
  { code: "BDT", symbol: "৳", name: "Bangladeshi taka", decimals: 2, regions: "BD" },
  { code: "NPR", symbol: "Rs", name: "Nepalese rupee", decimals: 2, regions: "NP" },
  { code: "LKR", symbol: "Rs", name: "Sri Lankan rupee", decimals: 2, regions: "LK" },
  { code: "MVR", symbol: "Rf", name: "Maldivian rufiyaa", decimals: 2, regions: "MV" },
  { code: "AFN", symbol: "؋", name: "Afghan afghani", decimals: 2, regions: "AF" },
  { code: "CNY", symbol: "¥", name: "Chinese yuan", decimals: 2, regions: "CN" },
  { code: "JPY", symbol: "¥", name: "Japanese yen", decimals: 0, regions: "JP" },
  { code: "KRW", symbol: "₩", name: "South Korean won", decimals: 0, regions: "KR" },
  { code: "HKD", symbol: "HK$", name: "Hong Kong dollar", decimals: 2, regions: "HK" },
  { code: "TWD", symbol: "NT$", name: "Taiwan dollar", decimals: 2, regions: "TW" },
  { code: "SGD", symbol: "S$", name: "Singapore dollar", decimals: 2, regions: "SG" },
  { code: "MYR", symbol: "RM", name: "Malaysian ringgit", decimals: 2, regions: "MY" },
  { code: "IDR", symbol: "Rp", name: "Indonesian rupiah", decimals: 0, regions: "ID" },
  { code: "THB", symbol: "฿", name: "Thai baht", decimals: 2, regions: "TH" },
  { code: "PHP", symbol: "₱", name: "Philippine peso", decimals: 2, regions: "PH" },
  { code: "VND", symbol: "₫", name: "Vietnamese dong", decimals: 0, regions: "VN" },
  { code: "MMK", symbol: "K", name: "Myanmar kyat", decimals: 0, regions: "MM" },
  { code: "KHR", symbol: "៛", name: "Cambodian riel", decimals: 0, regions: "KH" },
  { code: "AUD", symbol: "A$", name: "Australian dollar", decimals: 2, regions: "AU KI NR TV" },
  { code: "NZD", symbol: "NZ$", name: "New Zealand dollar", decimals: 2, regions: "NZ CK NU" },
  { code: "FJD", symbol: "FJ$", name: "Fijian dollar", decimals: 2, regions: "FJ" },
  { code: "CAD", symbol: "C$", name: "Canadian dollar", decimals: 2, regions: "CA" },
  { code: "MXN", symbol: "MX$", name: "Mexican peso", decimals: 2, regions: "MX" },
  { code: "BRL", symbol: "R$", name: "Brazilian real", decimals: 2, regions: "BR" },
  { code: "ARS", symbol: "AR$", name: "Argentine peso", decimals: 2, regions: "AR" },
  { code: "CLP", symbol: "CL$", name: "Chilean peso", decimals: 0, regions: "CL" },
  { code: "COP", symbol: "CO$", name: "Colombian peso", decimals: 0, regions: "CO" },
  { code: "PEN", symbol: "S/", name: "Peruvian sol", decimals: 2, regions: "PE" },
  { code: "UYU", symbol: "$U", name: "Uruguayan peso", decimals: 2, regions: "UY" },
  { code: "JMD", symbol: "J$", name: "Jamaican dollar", decimals: 2, regions: "JM" },
  { code: "TTD", symbol: "TT$", name: "Trinidad dollar", decimals: 2, regions: "TT" },
  { code: "CHF", symbol: "CHF", name: "Swiss franc", decimals: 2, regions: "CH LI" },
  { code: "SEK", symbol: "kr", name: "Swedish krona", decimals: 2, regions: "SE" },
  { code: "NOK", symbol: "kr", name: "Norwegian krone", decimals: 2, regions: "NO" },
  { code: "DKK", symbol: "kr", name: "Danish krone", decimals: 2, regions: "DK GL FO" },
  { code: "ISK", symbol: "kr", name: "Icelandic krona", decimals: 0, regions: "IS" },
  { code: "PLN", symbol: "zł", name: "Polish zloty", decimals: 2, regions: "PL" },
  { code: "CZK", symbol: "Kč", name: "Czech koruna", decimals: 2, regions: "CZ" },
  { code: "HUF", symbol: "Ft", name: "Hungarian forint", decimals: 0, regions: "HU" },
  { code: "RON", symbol: "lei", name: "Romanian leu", decimals: 2, regions: "RO" },
  { code: "BGN", symbol: "лв", name: "Bulgarian lev", decimals: 2, regions: "BG" },
  { code: "RSD", symbol: "RSD", name: "Serbian dinar", decimals: 0, regions: "RS" },
  { code: "UAH", symbol: "₴", name: "Ukrainian hryvnia", decimals: 2, regions: "UA" },
  { code: "RUB", symbol: "₽", name: "Russian ruble", decimals: 2, regions: "RU" },
  { code: "TRY", symbol: "₺", name: "Turkish lira", decimals: 2, regions: "TR" },
  { code: "GEL", symbol: "₾", name: "Georgian lari", decimals: 2, regions: "GE" },
  { code: "KZT", symbol: "₸", name: "Kazakh tenge", decimals: 2, regions: "KZ" },
  { code: "UZS", symbol: "soʻm", name: "Uzbek som", decimals: 0, regions: "UZ" },
  { code: "ILS", symbol: "₪", name: "Israeli shekel", decimals: 2, regions: "IL PS" },
  { code: "JOD", symbol: "JOD", name: "Jordanian dinar", decimals: 3, regions: "JO" },
  { code: "IQD", symbol: "IQD", name: "Iraqi dinar", decimals: 0, regions: "IQ" },
  { code: "IRR", symbol: "IRR", name: "Iranian rial", decimals: 0, regions: "IR" },
  { code: "EGP", symbol: "E£", name: "Egyptian pound", decimals: 2, regions: "EG" },
  { code: "MAD", symbol: "MAD", name: "Moroccan dirham", decimals: 2, regions: "MA" },
  { code: "TND", symbol: "TND", name: "Tunisian dinar", decimals: 3, regions: "TN" },
  { code: "DZD", symbol: "DZD", name: "Algerian dinar", decimals: 2, regions: "DZ" },
  { code: "NGN", symbol: "₦", name: "Nigerian naira", decimals: 2, regions: "NG" },
  { code: "GHS", symbol: "GH₵", name: "Ghanaian cedi", decimals: 2, regions: "GH" },
  { code: "KES", symbol: "KSh", name: "Kenyan shilling", decimals: 2, regions: "KE" },
  { code: "UGX", symbol: "USh", name: "Ugandan shilling", decimals: 0, regions: "UG" },
  { code: "TZS", symbol: "TSh", name: "Tanzanian shilling", decimals: 0, regions: "TZ" },
  { code: "ETB", symbol: "Br", name: "Ethiopian birr", decimals: 2, regions: "ET" },
  { code: "RWF", symbol: "RF", name: "Rwandan franc", decimals: 0, regions: "RW" },
  { code: "ZAR", symbol: "R", name: "South African rand", decimals: 2, regions: "ZA LS NA" },
  { code: "BWP", symbol: "P", name: "Botswana pula", decimals: 2, regions: "BW" },
  { code: "ZMW", symbol: "ZK", name: "Zambian kwacha", decimals: 2, regions: "ZM" },
  { code: "MUR", symbol: "Rs", name: "Mauritian rupee", decimals: 2, regions: "MU" },
  { code: "XOF", symbol: "CFA", name: "West African CFA franc", decimals: 0, regions: "SN CI ML BF NE TG BJ GW" },
  { code: "XAF", symbol: "FCFA", name: "Central African CFA franc", decimals: 0, regions: "CM GA CG TD CF GQ" },
];

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));
export const isCurrency = (code?: string) => !!code && BY_CODE.has(code.toUpperCase());
/** The currency for a code; an unknown code still formats, with the code as its symbol. */
export function currencyOf(code?: string): Currency {
  const c = (code || "").toUpperCase();
  return BY_CODE.get(c) || (/^[A-Z]{3}$/.test(c) ? { code: c, symbol: c, name: c, decimals: 2 } : BY_CODE.get("INR")!);
}

/** Search the list by code, name or symbol ("dollar", "eur", "$"). */
export function searchCurrencies(q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return CURRENCIES;
  return CURRENCIES.filter((c) => c.code.toLowerCase().includes(s) || c.name.toLowerCase().includes(s) || c.symbol.toLowerCase() === s);
}

/** First-run guess from a locale like "en-US" or "de_DE"; INR when it says nothing. */
export function currencyForLocale(locale?: string): string {
  const m = String(locale || "").match(/[-_]([A-Za-z]{2})(?:$|[-_@.])/);
  const region = m?.[1].toUpperCase();
  if (!region) return "INR";
  return CURRENCIES.find((c) => (c.regions || "").split(" ").includes(region))?.code || "INR";
}
/** The phone's currency, read from the JS locale (no native module needed). */
export function deviceCurrency(): string {
  try {
    return currencyForLocale(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return "INR";
  }
}

// ---------- Home currency and rates (set from settings) ----------
let home = "INR";
const NO_RATES: Record<string, number> = {};
let rateTable: Record<string, number> = NO_RATES;
const listeners = new Set<() => void>();
export const homeCurrency = () => home;
/** Words and forms that only exist in India (PAN, demat, UPI, PPF, April to March) show only with rupees at home. */
export const inIndia = () => homeCurrency() === "INR";
export const rates = () => rateTable;
/** Set the home currency and rates (called whenever settings change). */
export function setHomeCurrency(code?: string, r?: Record<string, number>) {
  const next = currencyOf(code || "INR").code;
  const nextRates = r || NO_RATES;
  if (next === home && nextRates === rateTable) return;
  home = next;
  rateTable = nextRates;
  for (const fn of listeners) fn();
}
/** For useSyncExternalStore: re-render money when the home currency changes. */
export function onHomeCurrency(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const homeSymbol = () => currencyOf(home).symbol;
/** One line for AI prompts: the owner's currency and how amounts are written. */
export function moneyNote(h: string = home) {
  const c = currencyOf(h);
  return c.code === "INR"
    ? "Owner is in India. Amounts are Indian rupees (₹, Indian format 1,25,000; lakh and crore words)."
    : `Amounts are in ${c.name} (${c.code}, written ${formatMoney(1234.5, c.code)}) unless a page says otherwise.`;
}
/** True when the home currency is the Indian rupee (Indian bank SMS, lakh words). */
export const isIndian = () => home === "INR";

// ---------- Formatting ----------
const formatters = new Map<string, (n: number) => string>();
/** Group digits: Indian 1,25,000 for INR, 125,000 otherwise. Intl when it works, a plain fallback when not. */
function grouper(code: string, decimals: number) {
  const key = `${code}:${decimals}`;
  const hit = formatters.get(key);
  if (hit) return hit;
  let f: (n: number) => string;
  try {
    const nf = new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
    f = (n) => nf.format(n);
    if (!/^1,00,000$|^100,000$/.test(f(100000))) throw new Error("no grouping");
  } catch {
    f = (n) => groupPlain(n, decimals, code === "INR");
  }
  formatters.set(key, f);
  return f;
}
/** Fallback grouping without Intl. */
export function groupPlain(n: number, decimals: number, indian: boolean) {
  const p = Math.pow(10, decimals);
  const [int, frac] = String(Math.round(Math.abs(n) * p) / p).split(".");
  let head = int;
  let out = "";
  if (indian && head.length > 3) {
    out = "," + head.slice(-3);
    head = head.slice(0, -3);
    while (head.length > 2) { out = "," + head.slice(-2) + out; head = head.slice(0, -2); }
  } else {
    while (head.length > 3) { out = "," + head.slice(-3) + out; head = head.slice(0, -3); }
  }
  return head + out + (frac ? "." + frac : "");
}

/** Symbol then number; letter symbols ("CHF", "kr") get a space. */
const join = (symbol: string, num: string) => (/[\p{L}.]$/u.test(symbol) ? `${symbol} ${num}` : `${symbol}${num}`);

/** Short form for tight places: ₹1.2L, ₹3Cr, ₹45k for INR; $1.2M, $45K, $3B otherwise. */
function shortNum(a: number, code: string): string | null {
  if (code === "INR") {
    if (a >= 1e7) return `${(a / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
    if (a >= 1e5) return `${(a / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
    if (a >= 1e4) return `${(a / 1e3).toFixed(0)}k`;
    return null;
  }
  if (a >= 1e9) return `${(a / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(a / 1e3).toFixed(0)}K`;
  return null;
}

export type MoneyOpts = { short?: boolean; sign?: boolean; /** Number only, no symbol (tables with a currency header). */ bare?: boolean };
/** "₹1,25,000", "−$12.50", "+€40", short "₹1.2L" / "$1.2M". Defaults to the home currency. */
export function formatMoney(amount: number, code: string = home, opts: MoneyOpts = {}): string {
  const c = currencyOf(code);
  const n = Number(amount) || 0;
  const a = Math.abs(n);
  const s = opts.sign ? (n > 0 ? "+" : n < 0 ? "−" : "") : n < 0 ? "−" : "";
  const num = (opts.short && shortNum(a, c.code)) || grouper(c.code, c.decimals)(a);
  return s + (opts.bare ? num : join(c.symbol, num));
}
/** What a hidden amount shows ("₹ ••••"). */
export const hiddenMoney = (code: string = home, dots = "••••") => `${currencyOf(code).symbol} ${dots}`;

// ---------- Conversion ----------
/** A page's currency: its own, else home. */
export const pageCurrency = (a?: { currency?: string }) => (a?.currency ? currencyOf(a.currency).code : home);
/** Home units per 1 unit of `code` (1 for home), or null when no rate is known. */
export function rateOf(code?: string, r: Record<string, number> = rateTable, h: string = home): number | null {
  const c = code ? currencyOf(code).code : h;
  if (c === h) return 1;
  const rate = Number(r[c]);
  return rate > 0 ? rate : null;
}
/** The currency an entry's amount is in: its page's (the page money left, or for income the page it went into). */
export function txnCurrency(t: { kind: string; from?: string; to?: string }, accounts: { id: string; currency?: string }[]) {
  const id = t.kind === "income" ? t.to : t.from;
  return pageCurrency(accounts.find((a) => a.id === id));
}
/** Amount in `code` as home currency, or null when no rate is known. Rates: home units per 1 foreign unit. */
export function toHome(amount: number, code?: string, r: Record<string, number> = rateTable, h: string = home): number | null {
  const c = code ? currencyOf(code).code : h;
  if (c === h) return amount;
  const rate = Number(r[c]);
  if (!(rate > 0)) return null;
  return Math.round(amount * rate * 100) / 100;
}
/** Balances of pages converted into home currency. Pages in a currency with no rate are left out and listed. */
export function balancesInHome<A extends { id: string; currency?: string }>(accounts: A[], bal: Record<string, number>, r: Record<string, number> = rateTable, h: string = home) {
  const out: Record<string, number> = {};
  const missing: A[] = [];
  for (const a of accounts) {
    const v = toHome(bal[a.id] || 0, a.currency, r, h);
    if (v === null) { missing.push(a); continue; }
    out[a.id] = v;
  }
  return { bal: out, missing };
}
/** Foreign currencies used by these pages (not home). */
export const foreignCodes = (accounts: { currency?: string; archived?: boolean }[], h: string = home) =>
  [...new Set(accounts.filter((a) => !a.archived && a.currency && currencyOf(a.currency).code !== h).map((a) => currencyOf(a.currency).code))].sort();

/** Read a frankfurter.app answer ({ base, rates: { INR: 83.1 } } for from=foreign) into home units per 1 foreign. */
export function rateFrom(json: any, home_: string): number | null {
  const v = Number(json?.rates?.[home_]);
  return v > 0 ? v : null;
}
/** Fetch today's rates for each foreign code into home (frankfurter.app, free, no key). Throws when offline. */
export async function fetchRates(codes: string[], h: string = home, get: typeof fetch = fetch): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const code of codes) {
    if (code === h) continue;
    const res = await get(`https://api.frankfurter.app/latest?from=${encodeURIComponent(code)}&to=${encodeURIComponent(h)}`);
    if (!res.ok) continue; // a currency frankfurter does not list: keep the typed rate
    const v = rateFrom(await res.json(), h);
    if (v) out[code] = v;
  }
  return out;
}

// ---------- Words in typed text ----------
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const COMMON_CODES = ["usd", "eur", "gbp", "aed", "sar", "qar", "kwd", "omr", "bhd", "cad", "aud", "nzd", "sgd", "chf", "jpy", "cny", "pkr", "bdt", "npr", "lkr", "myr", "zar", "hkd"];
const MONEY_WORDS = ["dollars?", "bucks", "euros?", "pounds?", "dirhams?", "riyals?", "dinars?", "yen"];
/** Regex source for a currency word or sign next to an amount: ₹ Rs INR, any symbol ($ € £ ¥), common
 *  codes (USD, EUR, AED...) and the home currency's own code and symbol. Used by the offline reader. */
export function currencyTokenSource(h: string = home) {
  const syms = new Set<string>(["₹", "$", "€", "£", "¥", "₩", "₱", "₦", "₺", "₪", "₫", "฿", "₴", "₽", "৳"]);
  const words = new Set<string>([...COMMON_CODES, ...MONEY_WORDS]);
  const c = currencyOf(h);
  words.add(c.code.toLowerCase());
  // Letter symbols ("kr", "R", "RM") need word edges so they never match inside a word; "R$", "S/" start with one.
  if (/^[\p{L}.]+$/u.test(c.symbol)) words.add(escapeRe(c.symbol.toLowerCase()));
  else syms.add(c.symbol);
  const symSrc = [...syms].sort((a, b) => b.length - a.length).map((x) => (/^\p{L}/u.test(x) ? "\\b" : "") + escapeRe(x)).join("|");
  const wordSrc = [...words].sort((a, b) => b.length - a.length).join("|");
  return `(?:${symSrc})|\\b(?:${wordSrc})\\b`;
}
