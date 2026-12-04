import { describe, expect, it } from "vitest";
import { binExpired, binTitle, checkup, loginsFromCsv, loginsToCsv, parseCsv, sameLogin, groupKey, searchLogins, strength, withHistory } from "../src/lib/bin";

const fields = [{ key: "site", label: "Website" }, { key: "password", label: "Password", secret: true }, { key: "loginPin", label: "Login PIN", secret: true }];

describe("recycle bin and password history", () => {
  it("expires bin items after 30 days and names them", () => {
    const now = Date.UTC(2026, 11, 4);
    expect(binExpired({ deletedAt: now - 29 * 86400000 }, now)).toBe(false);
    expect(binExpired({ deletedAt: now - 31 * 86400000 }, now)).toBe(true);
    expect(binTitle({ id: "b", of: "txn", rec: { amount: 450, note: "" }, deletedAt: now })).toEqual({ kind: "Entry", name: "₹450" });
    expect(binTitle({ id: "b", of: "card", rec: { site: "Netflix" }, deletedAt: now }).name).toBe("Netflix");
  });

  it("keeps old secrets when they change, newest first, only secrets", () => {
    const a = { site: "Mail", password: "old-1", loginPin: "1111", extra: [{ label: "T-PIN", value: "9999", secret: true }, { label: "Email", value: "a@x.in" }] };
    const b = withHistory(a, { ...a, site: "Gmail", password: "new-2", extra: [{ label: "T-PIN", value: "8888", secret: true }, { label: "Email", value: "b@x.in" }] }, fields, 1000);
    expect(b.history).toEqual([
      { key: "x:T-PIN", label: "T-PIN", value: "9999", at: 1000 },
      { key: "password", label: "Password", value: "old-1", at: 1000 },
    ]);
    const c = withHistory(b, { ...b, password: "new-3" }, fields, 2000);
    expect(c.history[0]).toEqual({ key: "password", label: "Password", value: "new-2", at: 2000 });
    expect(withHistory(undefined, { password: "x" }, fields)).toEqual({ password: "x" });
    expect(withHistory({ password: "same" }, { password: "same" }, fields).history).toBeUndefined();
  });
});

describe("password checkup", () => {
  it("rates strength", () => {
    expect(strength("")).toBe(0);
    expect(strength("password123")).toBeLessThanOrEqual(1);
    expect(strength("12345678")).toBeLessThanOrEqual(1);
    expect(strength("Tr7#kLm2pQ9!zXw4")).toBe(4);
  });
  it("finds weak, reused and old logins", () => {
    const now = Date.UTC(2026, 11, 4);
    const h = checkup([
      { id: "a", password: "Tr7#kLm2pQ9!zXw4", updatedAt: now },
      { id: "b", password: "Tr7#kLm2pQ9!zXw4", updatedAt: now - 400 * 86400000 },
      { id: "c", password: "qwerty12" },
      { id: "d" },
    ], now);
    expect(h).toEqual({ weak: ["c"], reused: [["a", "b"]], old: ["b"] });
  });
});

describe("password import", () => {
  it("reads CSV with quotes, commas and new lines", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"\nthere']]);
  });
  it("reads a Google / Chrome export", () => {
    const csv = "name,url,username,password,note\nexample.com,https://www.example.com/login,ravi@example.com,Pa55-word!,\n,https://shop.example.in/,ravi,abc,old account";
    expect(loginsFromCsv(csv)).toEqual([
      { cardType: "login", site: "example.com", url: "https://www.example.com/login", username: "ravi@example.com", password: "Pa55-word!", totp: "", note: "" },
      { cardType: "login", site: "shop.example.in", url: "https://shop.example.in/", username: "ravi", password: "abc", totp: "", note: "old account" },
    ]);
  });
  it("reads a Bitwarden export with 2FA keys", () => {
    const csv = "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,Forum,,,0,https://forum.example.org,kiran,S3cret!,JBSWY3DPEHPK3PXP";
    expect(loginsFromCsv(csv)[0]).toMatchObject({ site: "Forum", username: "kiran", password: "S3cret!", totp: "JBSWY3DPEHPK3PXP" });
  });
});

describe("password search", () => {
  const items = [
    { id: "1", site: "Netflix", url: "https://www.netflix.com", username: "me@example.com", usedAt: 5 },
    { id: "2", site: "Office mail", url: "https://mail.example.org", username: "ravi", note: "work netflix sharing", usedAt: 9 },
    { id: "3", site: "Bank", url: "https://netbanking.example.in", username: "1234", usedAt: 1 },
  ];
  it("ranks site matches first and needs every word", () => {
    expect(searchLogins(items, "net").map((x: any) => x.id)).toEqual(["1", "3", "2"]);
    expect(searchLogins(items, "work netflix").map((x: any) => x.id)).toEqual(["2"]);
    expect(searchLogins(items, "").map((x: any) => x.id)).toEqual(["2", "1", "3"]);
  });
  it("spots the same login and writes a Google-style CSV that reads back", () => {
    expect(sameLogin({ url: "https://www.netflix.com/in", username: "Me@Example.com" }, { site: "x", url: "netflix.com", username: "me@example.com" })).toBe(true);
    expect(sameLogin({ site: "A", username: "x" }, { site: "A", username: "y" })).toBe(false);
    const csv = loginsToCsv([{ site: "A, Inc", url: "https://a.example", username: "u", password: 'p"q', note: "" }]);
    expect(loginsFromCsv(csv)[0]).toMatchObject({ site: "A, Inc", password: 'p"q' });
  });
});

describe("groups are only the owner's", () => {
  it("never puts an item in a group by itself", async () => {
    const { groupOf, groupLabel } = await import("../src/lib/bin");
    expect(groupOf({ bank: "SBI" })).toBe("");
    expect(groupOf({ bank: "SBI", group: " SBI " })).toBe("sbi");
    expect(groupLabel("sbi", [{ group: "SBI" }])).toBe("SBI");
    expect(groupLabel("", [])).toBe("Not in a group");
  });
});

describe("grouping by bank or site", () => {
  it("puts one bank's items together", () => {
    expect(groupKey({ bank: "SBI" })).toBe("sbi");
    expect(groupKey({ bank: "State Bank of India" })).toBe("state");
    expect(groupKey({ bank: "HDFC Bank" })).toBe("hdfc");
    expect(groupKey({ site: "", url: "https://www.hdfcbank.com" })).toBe("hdfc");
    expect(groupKey({ site: "Netflix" })).toBe("netflix");
    expect(groupKey({})).toBe("other");
  });
});
