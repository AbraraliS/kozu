import { describe, expect, it } from "vitest";
import { fdValue, holdingValue, investedSoFar, maturingSoon, rdValue, summary, type Holding } from "../src/lib/invest";

const h = (p: Partial<Holding>): Holding => ({ id: Math.random().toString(36), asset: "other", name: "x", invested: 0, ...p });

describe("investments", () => {
  it("grows an FD quarterly and stops at maturity", () => {
    // 1,00,000 at 7% for exactly one year, quarterly: 100000 × (1.0175)^4 = 107185.90
    expect(fdValue(100000, 7, "2025-01-01", "2026-01-01")).toBeCloseTo(107185.9, 0);
    expect(fdValue(100000, 7, "2025-01-01", "2026-01-01", "simple")).toBeCloseTo(107000, 0);
    expect(fdValue(100000, 7, "2025-01-01", "2030-01-01", "quarterly", "2026-01-01")).toBeCloseTo(107185.9, 0);
  });

  it("adds up RD instalments", () => {
    const v = rdValue(5000, 6.5, "2026-01-10", "2026-03-10");
    expect(v).toBeGreaterThan(15000); // three instalments, a little interest
    expect(v).toBeLessThan(15100);
    expect(investedSoFar(h({ asset: "rd", invested: 5000, start: "2026-01-10" }), "2026-03-09")).toBe(10000);
  });

  it("values priced and hand-typed holdings", () => {
    expect(holdingValue(h({ asset: "stock", units: 12, price: 2450.5, invested: 25000 }), "2026-12-04")).toBe(29406);
    expect(holdingValue(h({ asset: "ppf", invested: 150000, value: 162340 }), "2026-12-04")).toBe(162340);
    expect(holdingValue(h({ asset: "crypto", units: 0.01, invested: 50000 }), "2026-12-04")).toBe(50000); // no price yet
  });

  it("sums gains by type and by account, leaving closed ones out", () => {
    const list = [
      h({ asset: "stock", where: "Zerodha", units: 10, price: 120, invested: 1000 }),
      h({ asset: "mf", where: "Groww", units: 50, price: 30, invested: 1400 }),
      h({ asset: "mf", where: "Zerodha", units: 10, price: 90, invested: 1000 }),
      h({ asset: "stock", where: "Zerodha", units: 5, price: 100, invested: 400, closed: true }),
    ];
    const s = summary(list, "2026-12-04");
    expect(s.invested).toBe(3400);
    expect(s.current).toBe(1200 + 1500 + 900);
    expect(s.gain).toBe(200);
    expect(s.byType.map((g) => g.key)).toEqual(["mf", "stock"]);
    expect(s.byWhere.find((g) => g.key === "Zerodha")).toMatchObject({ invested: 2000, current: 2100 });
  });

  it("lists deposits maturing soon", () => {
    const list = [h({ asset: "fd", maturity: "2026-12-20" }), h({ asset: "fd", maturity: "2027-06-01" }), h({ asset: "fd", maturity: "2026-11-01" })];
    expect(maturingSoon(list, "2026-12-04").length).toBe(1);
  });
});
