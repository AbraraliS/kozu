// Date words in a diary: "kal", "parso", "2 din pehle", "5 tarikh", "monday ko", "somvare", "12/11".
// Returns the day and the text without those words, so "5 tarikh" is not read as ₹5.
// A diary looks back, so "kal" / "kale" means yesterday and a weekday means the last one before today.
import { addDays, dayKey } from "./money";

const WEEKDAYS: [RegExp, number][] = [
  [/\b(sunday|ravivar|itvar|raviwar)e?\b/i, 0],
  [/\b(monday|somvar|somwar)e?\b/i, 1],
  [/\b(tuesday|mangalvar|mangalwar)e?\b/i, 2],
  [/\b(wednesday|budhvar|budhwar)e?\b/i, 3],
  [/\b(thursday|guruvar|guruwar|brihaspativar)e?\b/i, 4],
  [/\b(friday|shukravar|shukrawar|jumma|juma)e?\b/i, 5],
  [/\b(saturday|shanivar|shaniwar)e?\b/i, 6],
];
const DAY_AFTER = "(?:\\s*(?:ko|ne|na|nu|ke din|on|to|e))?";

const toDate = (key: string) => new Date(key + "T12:00:00");

export function dateIn(text: string, day: string): { date?: string; text: string } {
  let s = String(text);
  let date: string | undefined;
  const take = (re: RegExp, f: (m: RegExpMatchArray) => string | undefined) => {
    if (date) return;
    const m = s.match(re);
    if (!m) return;
    const d = f(m);
    if (!d) return;
    date = d;
    s = (s.slice(0, m.index) + " " + s.slice(m.index! + m[0].length)).replace(/\s+/g, " ").trim();
  };
  take(new RegExp(`\\b(parso|parson|day before yesterday|aagle divse|agle divas)${DAY_AFTER}\\b`, "i"), () => addDays(day, -2));
  take(new RegExp(`\\b(kal|kale|yesterday|gai kale|gaye kal)${DAY_AFTER}\\b`, "i"), () => addDays(day, -1));
  take(/\b(aaj|aje|today)\b/i, () => day);
  take(/\b(\d{1,2})\s*(din|days?|divas|divsa)\s*(pehle|pahle|ago|pela|pehla|pahela)\b/i, (m) => addDays(day, -Number(m[1])));
  take(/\b(last|pichhle|pichle|gaye|gai)\s*(week|hafte|athvadiye)\b/i, () => addDays(day, -7));
  // "5 tarikh", "on 5th", "5th ko": that date this month, or last month if it is still ahead.
  take(new RegExp(`\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:tarikh|tareekh|tarik|tarikhe|date)${DAY_AFTER}\\b|\\bon\\s+(\\d{1,2})(?:st|nd|rd|th)\\b|\\b(\\d{1,2})(?:st|nd|rd|th)${DAY_AFTER}\\b`, "i"), (m) => {
    const n = Number(m[1] || m[2] || m[3]);
    if (!(n >= 1 && n <= 31)) return undefined;
    const t = toDate(day);
    const c = new Date(t.getFullYear(), t.getMonth(), n, 12);
    if (c.getMonth() !== t.getMonth()) return undefined;
    if (dayKey(c) > day) c.setMonth(c.getMonth() - 1);
    return dayKey(c);
  });
  // "12/11" or "12-11" (day/month), this year or last if ahead.
  take(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/, (m) => {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return undefined;
    const t = toDate(day);
    let y = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : t.getFullYear();
    let c = new Date(y, mo - 1, d, 12);
    if (!m[3] && dayKey(c) > day) c = new Date(y - 1, mo - 1, d, 12);
    return dayKey(c);
  });
  for (const [re, wd] of WEEKDAYS) {
    take(new RegExp(re.source.replace(/\\b$/, "") + DAY_AFTER + "\\b", "i"), () => {
      const t = toDate(day);
      const back = (t.getDay() - wd + 7) % 7 || 7;
      return addDays(day, -back);
    });
  }
  return { date, text: s };
}
