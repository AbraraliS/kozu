import { describe, expect, it } from "vitest";
import { readBankSms, isSensitiveSms } from "../src/lib/sms";
import { MONEY, SKIP } from "./fixtures/sms-in";

describe("bank SMS corpus (made-up samples of real formats)", () => {
  it.each(MONEY)("%s", (_name, body, want) => {
    const r = readBankSms(body);
    expect(r, body).not.toBeNull();
    const { party, ...rest } = want;
    expect(r).toMatchObject(rest);
    if (party) expect(r!.party || "", body).toMatch(party);
  });
  it.each(SKIP)("skips: %s", (_name, body) => expect(readBankSms(body)).toBeNull());
  it("flags every code message as sensitive and no plain bank message", () => {
    for (const [, b] of SKIP.slice(0, 4)) expect(isSensitiveSms(b), b).toBe(true);
    for (const [, b] of MONEY) expect(isSensitiveSms(b), b).toBe(false);
  });
});

import { readFileSync } from "node:fs";
import { OTP_RE, SKIP_RE } from "../src/lib/sms";
describe("the phone-side filter (Kotlin) uses the same patterns", () => {
  const kt = readFileSync(new URL("../modules/kosh-sms/android/src/main/java/dev/criza/kosh/sms/SmsAlertReceiver.kt", import.meta.url), "utf8");
  const pat = (name: string) => {
    const line = kt.split("\n").find((l) => l.includes(`val ${name} = Regex("""(?i)`)) || "";
    return line.slice(line.indexOf("(?i)") + 4, line.lastIndexOf('"""'));
  };
  it("OTP", () => expect(pat("OTP")).toBe(OTP_RE.source));
  it("offers and failures", () => expect(pat("PROMO")).toBe(SKIP_RE.source));
});

import { dropCodes } from "../src/lib/redact";
describe("codes never reach any AI", () => {
  it("drops the sentence with a code and keeps the rest", () => {
    const t = "Paid rent today. 482913 is OTP for txn of INR 500. Lunch was 200.";
    const out = dropCodes(t);
    expect(out).not.toContain("482913");
    expect(out).toContain("Paid rent today.");
    expect(out).toContain("Lunch was 200.");
  });
  it("leaves text without codes alone", () => expect(dropCodes("chai 20, petrol 500")).toBe("chai 20, petrol 500"));
});
