import { describe, it, expect } from "vitest";
import * as C from "../src/lib/crypto.js";
import { parseQuick, balances, totals, flowGraph } from "../src/lib/money.js";
import { luhnOk, network, expiryDate } from "../src/lib/cards.js";

const fastKdf = { alg: "argon2id", m: 1024, t: 1, p: 1 };

describe("crypto", () => {
  it("wraps with password and recovery, encrypts records bound to id", async () => {
    const key = await C.generateVaultKey();
    const pw = await C.wrapForPassword(key, "correct horse battery", fastKdf);
    const { code, record } = await C.createRecovery(key);
    const k1 = await C.unwrapWithPassword(pw, "correct horse battery");
    const blob = await C.encryptJson(k1, "a", { hello: "world" });
    const k2 = await C.unwrapWithRecovery(record, code.toLowerCase());
    expect(await C.decryptJson(k2, "a", blob)).toEqual({ hello: "world" });
    await expect(C.decryptJson(k2, "b", blob)).rejects.toThrow();
    await expect(C.unwrapWithPassword(pw, "wrong")).rejects.toThrow();
  });
});

describe("money", () => {
  const accounts = [
    { id: "cash", name: "Cash in hand", kind: "cash", opening: 1000 },
    { id: "hdfc", name: "HDFC Bank", kind: "bank", opening: 5000, aliases: "hdfc" },
    { id: "rahul", name: "Rahul", kind: "person", opening: 0 },
  ];
  it("parses quick entries", () => {
    expect(parseQuick("450 petrol from hdfc", accounts, "cash")).toMatchObject({ kind: "expense", amount: 450, from: "hdfc", category: "Fuel" });
    expect(parseQuick("got 25k salary in hdfc", accounts, "cash")).toMatchObject({ kind: "income", amount: 25000, to: "hdfc", category: "Salary" });
    expect(parseQuick("lent 2000 to rahul", accounts, "cash")).toMatchObject({ kind: "transfer", from: "cash", to: "rahul" });
    expect(parseQuick("1,500 from cash to hdfc", accounts, "cash")).toMatchObject({ kind: "transfer", amount: 1500, from: "cash", to: "hdfc" });
  });
  it("balances and flow graph", () => {
    const txns = [
      { kind: "income", amount: 100, to: "hdfc", category: "Salary", date: "2026-12-01" },
      { kind: "expense", amount: 40, from: "hdfc", category: "Food", date: "2026-12-02" },
      { kind: "transfer", amount: 30, from: "hdfc", to: "rahul", date: "2026-12-02" },
      { kind: "transfer", amount: 10, from: "rahul", to: "hdfc", date: "2026-12-03" },
    ];
    const bal = balances(accounts, txns);
    expect(bal).toEqual({ cash: 1000, hdfc: 5040, rahul: 20 });
    expect(totals(accounts, bal).net).toBe(6060);
    const g = flowGraph(accounts, txns, "2026-12");
    expect(g.links.length).toBe(3);
  });
});

describe("cards", () => {
  it("checks numbers and expiry", () => {
    expect(luhnOk("4111 1111 1111 1111")).toBe(true);
    expect(network("4111111111111111")).toBe("VISA");
    expect(network("6521000000000000")).toBe("RuPay");
    expect(expiryDate({ kind: "payment", values: { expiry: "08/29" } }).date.getFullYear()).toBe(2029);
  });
});
