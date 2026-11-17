/** Task 6: fit modes. Every mode uses a whole-number scale in device pixels (R3.1, R3.2). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FIT_MODES, planFit } from "./fit";

const dpr = fc.constantFrom(1, 1.25, 1.5, 1.75, 2, 2.625, 3);
const size = fc.integer({ min: 4, max: 400 });
const avail = fc.integer({ min: 1, max: 4000 });

describe("planFit", () => {
  it("integer: the largest whole scale that fits", () => {
    expect(planFit("integer", 500, 400, 1, 96, 64).scale).toBe(5);
    expect(planFit("integer", 480, 320, 1, 96, 64).scale).toBe(5);
    expect(planFit("integer", 479, 320, 1, 96, 64).scale).toBe(4);
    expect(planFit("integer", 400, 300, 1.25, 96, 64).scale).toBe(5);
  });

  it("integer: the canvas is exactly the artboard times the scale, in device pixels", () => {
    const p = planFit("integer", 500, 400, 1.25, 96, 64);
    expect(p.layout.backingW).toBe(96 * p.scale);
    expect(p.layout.backingH).toBe(64 * p.scale);
    expect(p.layout.offsetX).toBe(0);
    expect(p.layout.offsetY).toBe(0);
  });

  it("contain: the canvas fills the container and the artboard is centered at a whole scale", () => {
    const p = planFit("contain", 500, 400, 1, 96, 64);
    expect(p.scale).toBe(5);
    expect(p.cssW).toBe(500);
    expect(p.cssH).toBe(400);
    expect(p.layout.offsetX).toBe(Math.floor((500 - 480) / 2));
    expect(p.layout.offsetY).toBe(Math.floor((400 - 320) / 2));
  });

  it("fixed: the scale you ask for, whatever the container", () => {
    expect(planFit("fixed", 10, 10, 1, 96, 64, 3).scale).toBe(3);
    expect(planFit("fixed", 5000, 5000, 1, 96, 64).scale).toBe(1);
    expect(planFit("fixed", 5000, 5000, 1, 96, 64, 2.9).scale).toBe(2);
    expect(planFit("fixed", 5000, 5000, 1, 96, 64, NaN).scale).toBe(1);
  });

  it("a container with no width yet gives scale 1; one with no height grows with the canvas", () => {
    expect(planFit("integer", 0, 0, 1, 96, 64).scale).toBe(1);
    expect(planFit("integer", 500, 0, 1, 96, 64).scale).toBe(5);
    expect(planFit("contain", 500, 0, 1, 96, 64)).toMatchObject({ scale: 5, cssW: 500, cssH: 320 });
  });

  it("the modes are the three the API names, and nothing offers a fractional scale", () => {
    expect([...FIT_MODES].sort()).toEqual(["contain", "fixed", "integer"]);
  });

  it("property: the scale is a whole number of at least 1 in every mode, and the artboard never needs a fraction of a device pixel", () => {
    fc.assert(
      fc.property(fc.constantFrom(...FIT_MODES), avail, avail, dpr, size, size, fc.double({ min: 0.5, max: 8, noNaN: true }), (mode, aw, ah, d, w, h, fixed) => {
        const p = planFit(mode, aw, ah, d, w, h, fixed);
        expect(Number.isInteger(p.scale)).toBe(true);
        expect(p.scale).toBeGreaterThanOrEqual(1);
        expect(p.layout.scale).toBe(p.scale);
        // The artboard at that scale fits in the backing store, or the scale is the minimum 1.
        expect(w * p.scale <= p.layout.backingW || p.scale === 1).toBe(true);
        expect(h * p.scale <= p.layout.backingH || p.scale === 1).toBe(true);
        expect(Number.isInteger(p.layout.offsetX) && Number.isInteger(p.layout.offsetY)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  it("property: no larger whole scale fits (integer and contain)", () => {
    fc.assert(
      fc.property(fc.constantFrom("integer" as const, "contain" as const), avail, avail, dpr, size, size, (mode, aw, ah, d, w, h) => {
        const p = planFit(mode, aw, ah, d, w, h);
        const next = p.scale + 1;
        expect(w * next > Math.round(aw * d) || h * next > Math.round(ah * d)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  it("property: a canvas sized by the plan measures back to the same scale (no shrinking loop when the container grows with the canvas), also at fractional DPR", () => {
    fc.assert(
      fc.property(avail, avail, dpr, size, size, (aw, ah, d, w, h) => {
        const first = planFit("integer", aw, ah, d, w, h);
        // The container now is exactly as big as the canvas the plan made (the page lets it grow with its content).
        const again = planFit("integer", first.cssW, first.cssH, d, w, h);
        expect(again.scale).toBe(first.scale);
        // A browser reports the box to a fraction of a CSS pixel at most: half a device pixel of noise changes nothing.
        const noisy = planFit("integer", first.cssW - 0.4 / d, first.cssH - 0.4 / d, d, w, h);
        expect(noisy.scale).toBe(first.scale);
      }),
      { numRuns: 500 },
    );
  });

  it("property: contain and integer pick the same scale for the same box", () => {
    fc.assert(
      fc.property(avail, avail, dpr, size, size, (aw, ah, d, w, h) => {
        expect(planFit("contain", aw, ah, d, w, h).scale).toBe(planFit("integer", aw, ah, d, w, h).scale);
      }),
      { numRuns: 300 },
    );
  });
});
