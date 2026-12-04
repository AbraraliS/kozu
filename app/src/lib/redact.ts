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
