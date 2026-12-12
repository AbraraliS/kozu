import { guessCsvMap, parseCsv, statementRows } from "@app/actual";
import { dropCodes, redact } from "@app/redact";

export function readStatement(text: string, dayFirst?: boolean) {
  const all = parseCsv(text);
  const at = all.findIndex((row, index) => index < 30 && !!guessCsvMap(row));
  if (at < 0) throw new Error("Could not find date and amount columns.");
  const header = all[at];
  if (header.some((name) => /password|passcode|cvv|cvc|totp|card[ _-]*(?:number|no\b)|aadhaar|passport/i.test(name))) {
    throw new Error("Choose a bank statement with date, amount and description columns.");
  }
  const map = guessCsvMap(header, all.slice(at + 1, at + 20))!;
  const output = statementRows(all.slice(at + 1).map((row) => {
    if (map.note < 0) return row;
    const clean = [...row];
    clean[map.note] = redact(dropCodes(row[map.note] || "")).replace(/\b(password|passphrase|pin)\s*[:=]\s*\S+/gi, "$1 [removed]");
    return clean;
  }), { ...map, dayFirst: dayFirst ?? map.dayFirst });
  return { ...output, dayFirst: dayFirst ?? map.dayFirst };
}
