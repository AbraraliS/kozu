import { describe, expect, it } from "vitest";
import { cropForFrame } from "../src/lib/cardframe";

describe("card frame crop", () => {
  it("maps the frame onto a taller-than-screen photo", () => {
    // 3000x4000 photo shown on a 1000x2000 view: scale 0.5, 250 px cut on each side horizontally.
    const r = cropForFrame({ w: 3000, h: 4000 }, { w: 1000, h: 2000 }, { x: 100, y: 500, w: 800, h: 504 }, 0);
    expect(r.w).toBe(1600);
    expect(r.h).toBe(1008);
    expect(r.x).toBe(700); // (100 + 250 px cut) / 0.5
    expect(r.y).toBe(1000);
  });
  it("adds a margin and stays inside the photo", () => {
    const r = cropForFrame({ w: 1000, h: 800 }, { w: 1000, h: 800 }, { x: 0, y: 0, w: 1000, h: 630 }, 0.1);
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
    expect(r.w).toBe(1000);
    expect(r.h).toBeLessThanOrEqual(800);
  });
});
