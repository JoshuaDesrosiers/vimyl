import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decodePng, isPng } from "./png";
import { encodePng, rgbaOf, type PngOptions } from "./test-files";

/** The RGBA a decoder must give back for an 8 bit RGBA image written with `options` (the encoder scales to the file's depth, the decoder back). */
function expectRgba(type: number, depth: number, rgba: Uint8Array): Uint8Array {
  const out = rgba.slice();
  for (let i = 0; i < out.length; i += 4) {
    if (type === 0 || type === 4) {
      const gray = out[i]!;
      out[i + 1] = gray;
      out[i + 2] = gray;
    }
    if (type === 0 || type === 2) out[i + 3] = 255;
  }
  void depth;
  return out;
}

/** Image values that survive a trip through `depth` bits: multiples of 255 / (2^depth - 1). */
function snap(v: number, depth: number): number {
  if (depth >= 8) return v;
  const max = (1 << depth) - 1;
  return Math.round((Math.round((v * max) / 255) * 255) / max);
}

describe("PNG decoding (R5.1)", () => {
  it("recognizes the signature and rejects other bytes with a reason", () => {
    expect(isPng(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10))).toBe(true);
    expect(isPng(Uint8Array.of(1, 2, 3))).toBe(false);
    const r = decodePng(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostics[0]!.message).toMatch(/not a PNG/);
  });

  it("reads a small RGBA image exactly, with straight alpha", () => {
    const px = rgbaOf([
      [[255, 0, 0, 255], [0, 255, 0, 128]],
      [[0, 0, 255, 0], [1, 2, 3, 4]],
    ]);
    const r = decodePng(encodePng(2, 2, px));
    expect(r.ok && [r.image.w, r.image.h, [...r.image.rgba]]).toEqual([2, 2, [...px]]);
  });

  it("property: RGBA 8 and 16 bit, every filter, with and without Adam7, decode to the pixels that were written", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 19 }),
        fc.integer({ min: 1, max: 13 }),
        fc.constantFrom<0 | 1 | 2 | 3 | 4 | "mixed">(0, 1, 2, 3, 4, "mixed"),
        fc.boolean(),
        fc.constantFrom<8 | 16>(8, 16),
        fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 19 * 13 * 4, maxLength: 19 * 13 * 4 }),
        (w, h, filter, interlace, depth, bytes) => {
          const rgba = Uint8Array.from(bytes.slice(0, w * h * 4));
          const r = decodePng(encodePng(w, h, rgba, { type: 6, depth, filter, interlace }));
          expect(r.ok).toBe(true);
          if (r.ok) expect([...r.image.rgba]).toEqual([...rgba]);
        },
      ),
      { numRuns: 80 },
    );
  });

  it("property: RGB, gray and gray+alpha at every depth they allow, with filters and interlacing", () => {
    const combos: [0 | 2 | 4, 1 | 2 | 4 | 8 | 16][] = [
      [0, 1], [0, 2], [0, 4], [0, 8], [0, 16],
      [2, 8], [2, 16],
      [4, 8], [4, 16],
    ];
    fc.assert(
      fc.property(
        fc.constantFrom(...combos),
        fc.integer({ min: 1, max: 17 }),
        fc.integer({ min: 1, max: 11 }),
        fc.constantFrom<0 | 1 | 2 | 3 | 4 | "mixed">(0, 1, 2, 3, 4, "mixed"),
        fc.boolean(),
        fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 17 * 11 * 4, maxLength: 17 * 11 * 4 }),
        ([type, depth], w, h, filter, interlace, bytes) => {
          const rgba = Uint8Array.from(bytes.slice(0, w * h * 4).map((v) => snap(v, depth)));
          const r = decodePng(encodePng(w, h, rgba, { type, depth, filter, interlace }));
          expect(r.ok).toBe(true);
          if (r.ok) expect([...r.image.rgba]).toEqual([...expectRgba(type, depth, rgba)]);
        },
      ),
      { numRuns: 120 },
    );
  });

  it("reads palette images at 1, 2, 4 and 8 bits, with tRNS alpha", () => {
    const palette = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [10, 20, 30]];
    for (const depth of [2, 4, 8] as const) {
      const idx = [0, 1, 2, 3, 3, 2, 1, 0, 1, 2, 3, 0];
      const rgba = Uint8Array.from(idx.flatMap((i) => [i, 0, 0, 255]));
      const opts: PngOptions = { type: 3, depth, palette, alpha: [255, 128, 0], filter: "mixed" };
      const r = decodePng(encodePng(4, 3, rgba, opts));
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      idx.forEach((i, n) => {
        const a = i < 3 ? [255, 128, 0][i]! : 255;
        expect([...r.image.rgba.subarray(n * 4, n * 4 + 4)]).toEqual([...palette[i]!, a]);
      });
    }
    const one = decodePng(encodePng(8, 1, Uint8Array.from([0, 1, 0, 1, 1, 0, 1, 0].flatMap((i) => [i, 0, 0, 255])), { type: 3, depth: 1, palette: [[0, 0, 0], [255, 255, 255]] }));
    expect(one.ok && [...one.image.rgba].filter((_, i) => i % 4 === 0)).toEqual([0, 255, 0, 255, 255, 0, 255, 0]);
  });

  it("tRNS makes the named gray or RGB color transparent", () => {
    const g = decodePng(encodePng(2, 1, rgbaOf([[[7, 7, 7, 255], [9, 9, 9, 255]]]), { type: 0, transparent: [7] }));
    expect(g.ok && [g.image.rgba[3], g.image.rgba[7]]).toEqual([0, 255]);
    const c = decodePng(encodePng(2, 1, rgbaOf([[[1, 2, 3, 255], [4, 5, 6, 255]]]), { type: 2, transparent: [1, 2, 3] }));
    expect(c.ok && [c.image.rgba[3], c.image.rgba[7]]).toEqual([0, 255]);
  });

  it("damaged files are diagnostics, never exceptions", () => {
    const good = encodePng(4, 4, new Uint8Array(64).fill(200));
    const cut = decodePng(good.subarray(0, 40));
    expect(cut.ok).toBe(false);
    const noData = decodePng(good.subarray(0, 8));
    expect(noData.ok).toBe(false);
    // Corrupt the compressed bytes.
    const bad = good.slice();
    for (let i = 41; i < 50; i++) bad[i] = 0xff;
    expect(() => decodePng(bad)).not.toThrow();
    fc.assert(
      fc.property(fc.array(fc.nat({ max: good.length - 1 }), { maxLength: 6 }), fc.array(fc.integer({ min: 0, max: 255 }), { maxLength: 6 }), (at, vals) => {
        const m = good.slice();
        at.forEach((i, n) => (m[i] = vals[n] ?? 0));
        expect(() => decodePng(m)).not.toThrow();
      }),
      { numRuns: 200 },
    );
  });
});
