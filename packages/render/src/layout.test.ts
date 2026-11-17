import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { backingSize, computeLayout, integerScale } from "./layout";

describe("layout (R3.3, R5.2)", () => {
  it("scale = floor(min(availW*dpr / w, availH*dpr / h)), at least 1", () => {
    expect(computeLayout(960, 640, 1, 96, 64).scale).toBe(10);
    expect(computeLayout(400, 300, 1.25, 96, 64).scale).toBe(5);
    expect(computeLayout(100, 100, 1, 96, 64).scale).toBe(1);
    expect(computeLayout(10, 10, 1, 96, 64).scale).toBe(1);
  });

  it("backing store is css x dpr, and the css size maps back to whole device pixels", () => {
    const l = computeLayout(401, 301, 1.5, 96, 64);
    expect([l.backingW, l.backingH]).toEqual([602, 452]);
    expect(l.styleW * 1.5).toBeCloseTo(602, 9);
    expect(backingSize(0, 2)).toBe(1);
  });

  it("centers on integer offsets", () => {
    const l = computeLayout(500, 400, 1, 96, 64);
    expect(l.scale).toBe(5);
    expect([l.offsetX, l.offsetY]).toEqual([10, 40]);
  });

  it("bad dpr falls back to 1", () => {
    expect(computeLayout(100, 100, 0, 10, 10).backingW).toBe(100);
    expect(computeLayout(100, 100, NaN, 10, 10).backingW).toBe(100);
    expect(integerScale(Infinity, 5, 1, 1)).toBe(5);
  });
});

describe("property: layout", () => {
  const args = fc.record({
    cssW: fc.integer({ min: 1, max: 4000 }),
    cssH: fc.integer({ min: 1, max: 4000 }),
    dpr: fc.constantFrom(1, 1.25, 1.5, 1.75, 2, 2.625, 3, 0.75),
    w: fc.integer({ min: 1, max: 512 }),
    h: fc.integer({ min: 1, max: 512 }),
  });

  it("the scale is a positive integer, the artboard fits when it can, offsets are whole and centered", () => {
    fc.assert(
      fc.property(args, ({ cssW, cssH, dpr, w, h }) => {
        const l = computeLayout(cssW, cssH, dpr, w, h);
        expect(Number.isInteger(l.scale) && l.scale >= 1).toBe(true);
        expect(Number.isInteger(l.offsetX) && Number.isInteger(l.offsetY)).toBe(true);
        if (l.backingW >= w && l.backingH >= h) {
          expect(w * l.scale).toBeLessThanOrEqual(l.backingW);
          expect(h * l.scale).toBeLessThanOrEqual(l.backingH);
          expect(l.offsetX).toBeGreaterThanOrEqual(0);
          // the next scale up would not fit: it is the largest integer that does
          expect(w * (l.scale + 1) > l.backingW || h * (l.scale + 1) > l.backingH).toBe(true);
          // centered within one pixel
          expect(Math.abs(l.offsetX - (l.backingW - w * l.scale - l.offsetX))).toBeLessThanOrEqual(1);
          expect(Math.abs(l.offsetY - (l.backingH - h * l.scale - l.offsetY))).toBeLessThanOrEqual(1);
        }
      }),
    );
  });
});
