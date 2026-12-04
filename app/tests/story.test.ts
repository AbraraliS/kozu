import { describe, expect, it } from "vitest";
import { parseDiary } from "../src/lib/parse";

const accounts = [
  { id: "cash", name: "Cash", kind: "cash" as const },
  { id: "upi", name: "UPI", kind: "wallet" as const },
  { id: "bank", name: "Bank", kind: "bank" as const },
];
const row = (p: any) => [p.action || "add", p.kind, p.amount, p.from, p.to, p.date];

describe("long stories (offline reader)", () => {
  it("books held money, a monthly duty, moves into a new bank and an order for family", () => {
    const text =
      "on 03/11 someone gave 80k to my mummy and said give it to the Y every month 4k - my mummy gave me 80k and said keep it and give me 4k each month - " +
      "now moving it to bank - on 5/11 i transferred 12k to my bank kotak - on 6/11 again transferred 30k to my bank kotak, " +
      "also on 8/11 i ordered a mixer on amazon for 1850rs for my sister and she sent me 1900.";
    const r = parseDiary(text, accounts as any, "2026-11-20", []);
    expect(r.story).toBe(true);
    expect(r.entries.map(row)).toEqual([
      ["add", "transfer", 80000, "new:Mummy", "cash", "2026-11-03"],
      ["repeat", "transfer", 4000, "cash", "new:Mummy", "2026-11-03"],
      ["add", "transfer", 12000, "cash", "new:Kotak", "2026-11-05"],
      ["add", "transfer", 30000, "cash", "new:Kotak", "2026-11-06"],
      ["add", "transfer", 1850, "upi", "new:Sister", "2026-11-08"],
      ["add", "transfer", 1900, "new:Sister", "cash", "2026-11-08"],
    ]);
    // A story is a draft to check, never booked as sure.
    expect(r.entries.every((e) => e.confidence === "low")).toBe(true);
  });

  it("opens a page for any bank named after 'my bank', even one it does not know", () => {
    const r = parseDiary("transferred 5000 to my bank saraswat", accounts as any, "2026-11-20", []);
    expect(r.entries[0]).toMatchObject({ kind: "transfer", amount: 5000, from: "cash", to: "new:Saraswat", newKind: "bank" });
  });

  it("keeps short lines quick and sure", () => {
    const r = parseDiary("petrol 450 cash", accounts as any, "2026-11-20", []);
    expect(r.story).toBe(false);
    expect(r.entries[0]).toMatchObject({ kind: "expense", amount: 450, from: "cash", confidence: "high" });
  });
});
