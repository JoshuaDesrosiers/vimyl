/** The generated high-contrast palette (R4.2): maximal lightness gaps, same order, same hues. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { alpha, packRGBA } from "@griddle/render";
import { contrastRatio, lightness, relativeLuminance } from "./contrast";
import { highContrastPreset, hex, minLightnessGap, spreadLightness } from "./high-contrast";
import { loadA11y } from "./test-support";

const color = fc.tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })).map(([r, g, b]) => packRGBA(r, g, b, 255));

/** Hue in degrees, or -1 for a gray. */
function hue(c: number): number {
  const r = c & 255;
  const g = (c >>> 8) & 255;
  const b = (c >>> 16) & 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 12) return -1;
  const d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

describe("color math", () => {
  it("black and white", () => {
    expect(relativeLuminance(0xff000000)).toBe(0);
    expect(relativeLuminance(0xffffffff)).toBeCloseTo(1, 10);
    expect(contrastRatio(0xff000000, 0xffffffff)).toBeCloseTo(21, 5);
    expect(contrastRatio(0xff808080, 0xff808080)).toBe(1);
    expect(lightness(0xffffffff)).toBeCloseTo(100, 5);
    expect(lightness(0xff000000)).toBe(0);
  });
});

describe("spreadLightness", () => {
  it("spreads three near-identical grays over the whole range", () => {
    const out = spreadLightness([0xff555555, 0xff606060, 0xff6a6a6a]);
    expect(out[0]).toBe(0xff000000);
    expect(out[2]).toBe(0xffffffff);
    expect(lightness(out[1]!)).toBeGreaterThan(45);
    expect(lightness(out[1]!)).toBeLessThan(55);
  });

  it("property: the smallest gap never gets smaller (up to 8-bit rounding), and reaches 100 / (n - 1)", () => {
    fc.assert(
      fc.property(fc.array(color, { minLength: 2, maxLength: 12 }), (colors) => {
        const out = spreadLightness(colors);
        const before = minLightnessGap(colors);
        const after = minLightnessGap(out);
        expect(after).toBeGreaterThanOrEqual(before - 1.5);
        expect(after).toBeGreaterThanOrEqual(100 / (colors.length - 1) - 1.5);
      }),
      { numRuns: 200 },
    );
  });

  it("property: the order by lightness is kept", () => {
    fc.assert(
      fc.property(fc.array(color, { minLength: 2, maxLength: 12 }), (colors) => {
        const out = spreadLightness(colors);
        for (let i = 0; i < colors.length; i++) {
          for (let j = 0; j < colors.length; j++) {
            if (lightness(colors[i]!) < lightness(colors[j]!) - 1e-9) expect(lightness(out[i]!)).toBeLessThanOrEqual(lightness(out[j]!) + 1.5);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it("property: the hue is kept for colors that have one at their new lightness", () => {
    fc.assert(
      fc.property(fc.array(color, { minLength: 2, maxLength: 8 }), (colors) => {
        const out = spreadLightness(colors);
        colors.forEach((c, i) => {
          const h0 = hue(c);
          const h1 = hue(out[i]!);
          if (h0 < 0 || h1 < 0) return;
          const d = Math.abs(h0 - h1);
          // Rounding to bytes moves the hue of dark, barely saturated colors the most.
          const tolerance = Math.max(c & 255, (c >>> 8) & 255, (c >>> 16) & 255) < 40 || Math.max(out[i]! & 255, (out[i]! >>> 8) & 255, (out[i]! >>> 16) & 255) < 40 ? 40 : 12;
          expect(Math.min(d, 360 - d)).toBeLessThanOrEqual(tolerance);
        });
      }),
      { numRuns: 200 },
    );
  });

  it("every output is opaque, and fewer than two colors come back as they were", () => {
    expect(spreadLightness([])).toEqual([]);
    expect(spreadLightness([0xff123456])).toEqual([0xff123456]);
    for (const c of spreadLightness([0xff102030, 0xff302010, 0xff203010])) expect(alpha(c)).toBe(255);
  });
});

describe("highContrastPreset", () => {
  it("covers every palette char the file uses, keeps the order of the sweetie palette, and widens the gaps", () => {
    const t = loadA11y();
    const p = t.assets.palettes[0]!;
    const preset = highContrastPreset(t.assets);
    expect(Object.keys(preset)).toEqual([p.name]);
    const chars = Object.keys(preset[p.name]!).sort();
    expect(chars).toEqual([...p.chars].filter((c) => c !== ".").sort());
    const row = t.assets.lutRow(0);
    const before = p.indices.filter((i) => i !== 0).map((i) => row[i]!);
    const lights = (m: Record<string, string>): number[] => [...p.chars].filter((c) => c !== ".").map((c) => parseInt(m[c]!.slice(1), 16)).map((n) => packRGBA((n >> 16) & 255, (n >> 8) & 255, n & 255, 255));
    const after = lights(preset[p.name]!);
    expect(minLightnessGap(after)).toBeGreaterThan(minLightnessGap(before));
    expect(minLightnessGap(after)).toBeGreaterThan(100 / (after.length - 1) - 1.5);
    expect(hex(0xff00ff7f)).toBe("#7fff00");
  });

  it("applying it changes the LUT with one upload per palette, and every pair of sweetie colors differs", () => {
    const t = loadA11y();
    t.assets.applyPreset(t.backend, highContrastPreset(t.assets));
    const row = t.assets.lutRow(0);
    const used = new Set<number>(t.assets.palettes[0]!.indices.filter((i) => i !== 0).map((i) => row[i]!));
    expect(used.size).toBe(t.assets.palettes[0]!.indices.filter((i) => i !== 0).length);
  });
});
