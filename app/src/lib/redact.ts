// Before anything goes to a cloud AI provider (Groq, Gemini, OpenAI, Claude...), numbers that identify a person
// or an account are masked on the phone. The provider still gets amounts and words, enough to help, but not
// card, Aadhaar, PAN, account, IFSC, UPI ID, phone numbers or e-mail addresses. Your own server gets the text as is.
// Rupee amounts stay: they carry ₹, Rs, commas or are short.

const RULES: [RegExp, string][] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  [/\b[\w.-]{2,}@(?:ok\w+|ybl|ibl|axl|upi|paytm|apl|yapl|icici|sbi|hdfc\w*|kotak|axis\w*|fbl|pnb|boi|cnrb|barodampay|idfcbank|jupiteraxis|slc|freecharge)\b/gi, "[upi id]"],
  [/\b[A-Z]{5}\d{4}[A-Z]\b/g, "[PAN]"],
  [/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, "[IFSC]"],
  [/\b(?:\d[ -]?){15,18}\d\b/g, "[card number]"],
  [/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, "[Aadhaar/ID number]"],
  [/(?:\+91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b/g, "[phone]"],
  [/\b(?:[A-Z]{2}\d{2}[ -]?\d{4}\d{7})\b/g, "[licence number]"],
  [/\b(?:a\/?c|acct|account)\s*(?:no\.?|number)?\s*[:#]?\s*[xX*]*\d{6,18}\b/gi, "[account number]"],
  [/\b\d{9,18}\b/g, "[number]"],
];

export function redact(text: string) {
  let out = text;
  for (const [re, label] of RULES) out = out.replace(re, label);
  return out;
}

// Login, payment and mandate codes (also used by lib/sms and, as the same pattern, SmsAlertReceiver.kt).
export const OTP_RE = /\b(otp|one[ -]time[ -](?:password|passcode|code|pin)|verification[ -]code|security[ -]code|login[ -]code|auth(?:entication|ori[sz]ation)?[ -]code|passcode|cvv|m-?pin|upi[ -]pin|is your (?:[a-z]+ ){0,3}(?:code|pin)|do not share|never share (?:this|your) (?:code|otp)|use \d{4,8} (?:as|to)|\d{4,8} is (?:the|your))\b/i;
/** Every AI call, to any server (own or cloud): a sentence that carries a login or payment code is removed
 *  before the text leaves the phone. Codes are never needed to answer a question. */
export function dropCodes(text: string) {
  if (!OTP_RE.test(text)) return text;
  return text.split(/(?<=[.!?\n])/).map((part) => (OTP_RE.test(part) ? "[code removed] " : part)).join("");
}
