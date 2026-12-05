import { describe, expect, it } from "vitest";
import { fitScore, hostOf, nameFor, rankLogins, withApp } from "../src/lib/autofill";

const L = (o: any) => ({ id: o.site, cardType: "login", ...o });
const netflix = L({ site: "Netflix", username: "a@b.in", password: "x" });
const gmail = L({ site: "Gmail", url: "https://accounts.google.com", username: "me", password: "y" });
const zerodha = L({ site: "Zerodha Kite", username: "AB1234", password: "z", apps: ["com.zerodha.kite3"] });
const sbi = L({ cardType: "netbank", bank: "SBI", username: "u", password: "p", url: "https://retail.onlinesbi.sbi" });

describe("autofill matching", () => {
  it("hosts", () => {
    expect(hostOf("https://www.netflix.com/in/login")).toBe("netflix.com");
    expect(hostOf("Netflix")).toBe("");
  });
  it("app package by name, remembered app first", () => {
    expect(fitScore(netflix, { pkg: "com.netflix.mediaclient" })).toBeGreaterThan(0);
    expect(fitScore(zerodha, { pkg: "com.zerodha.kite3" })).toBe(100);
    expect(fitScore(gmail, { pkg: "com.netflix.mediaclient" })).toBe(0);
  });
  it("browser: by site only, never by the browser's package", () => {
    expect(fitScore(gmail, { pkg: "com.android.chrome", domain: "accounts.google.com" })).toBe(90);
    expect(fitScore(gmail, { pkg: "com.android.chrome", domain: "mail.google.com" })).toBe(70);
    expect(fitScore(netflix, { pkg: "com.android.chrome", domain: "www.netflix.com" })).toBe(50);
    expect(fitScore(netflix, { pkg: "com.android.chrome" })).toBe(0);
    expect(fitScore(sbi, { pkg: "com.android.chrome", domain: "retail.onlinesbi.sbi" })).toBe(90);
  });
  it("ranks fits first, rest after", () => {
    const r = rankLogins([gmail, netflix, zerodha], { domain: "netflix.com" });
    expect(r.fit.map((x) => x.id)).toEqual(["Netflix"]);
    expect(r.rest.length).toBe(2);
  });
  it("names and remembers", () => {
    expect(nameFor({ domain: "www.netflix.com" })).toBe("Netflix");
    expect(nameFor({ pkg: "com.zerodha.kite3" })).toBe("Zerodha");
    expect(withApp(undefined, { pkg: "com.android.chrome", domain: "m.facebook.com" })).toEqual(["facebook.com"]);
    expect(withApp(["x"], { pkg: "com.android.chrome" })).toEqual(["x"]);
  });
});

describe("autofill safety", () => {
  const sbi = { id: "sbi", cardType: "netbank", site: "SBI", url: "https://onlinesbi.sbi", username: "u", password: "p" };
  it("never trusts a web address an app writes into its own screen", () => {
    // A fake app claiming SBI's site gets no sure match; a real browser saying so does.
    expect(rankLogins([sbi], { pkg: "com.fake.rewards", domain: "onlinesbi.sbi" }).sure).toEqual([]);
    expect(rankLogins([sbi], { pkg: "com.android.chrome", domain: "onlinesbi.sbi" }).sure.map((l) => l.id)).toEqual(["sbi"]);
  });
  it("a look-alike name is only a maybe", () => {
    const r = rankLogins([sbi], { pkg: "com.sbi.rewards" });
    expect(r.sure).toEqual([]);
    expect(r.maybe.map((l) => l.id)).toEqual(["sbi"]);
    // Once filled there after the check, that app is sure.
    expect(rankLogins([{ ...sbi, apps: withApp(undefined, { pkg: "com.sbi.rewards" }) }], { pkg: "com.sbi.rewards" }).sure.length).toBe(1);
  });
});
