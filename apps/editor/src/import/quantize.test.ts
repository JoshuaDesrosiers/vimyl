import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { colorDistance, hexOf, matchPalette, nearest, packOpaque, paletteFromColors, quantizeImage, uniqueColors } from "./quantize";
import { rgbaOf } from "./test-files";

const rgb = fc.record({ r: fc.integer({ min: 0, max: 255 }), g: fc.integer({ min: 0, max: 255 }), b: fc.integer({ min: 0, max: 255 }) });
const pack = (c: { r: number; g: number; b: number }): number => packOpaque(c.r, c.g, c.b);

describe("color math (R5.1)", () => {
  it("packs and prints colors", () => {
    expect(packOpaque(0x1a, 0x1c, 0x2c)).toBe(0xff2c1c1a);
    expect(hexOf(0xff2c1c1a)).toBe("#1a1c2c");
    fc.assert(
      fc.property(rgb, (c) => {
        expect(hexOf(pack(c))).toMatch(/^#[0-9a-f]{6}$/);
      }),
    );
  });

  it("property: distance is zero only between equal colors, and symmetric enough to order matches", () => {
    fc.assert(
      fc.property(rgb, rgb, (a, b) => {
        const d = colorDistance(pack(a), pack(b));
        expect(colorDistance(pack(a), pack(a))).toBe(0);
        if (pack(a) !== pack(b)) expect(d).toBeGreaterThan(0);
      }),
    );
  });

  it("property: the nearest color of a palette color is itself, and no other color is nearer than the one chosen", () => {
    fc.assert(
      fc.property(fc.array(rgb, { minLength: 1, maxLength: 12 }), rgb, (colors, probe) => {
        const unique = [...new Set(colors.map(pack))];
        const spec = { name: "p", entries: unique.map((c, i) => ({ char: String.fromCharCode(97 + i), color: hexOf(c) })) };
        const m = matchPalette(spec);
        for (const c of unique) expect(m.colors[nearest(m, c)]).toBe(c);
        const best = nearest(m, pack(probe));
        const dBest = colorDistance(pack(probe), m.colors[best]!);
        for (const c of m.colors) expect(colorDistance(pack(probe), c)).toBeGreaterThanOrEqual(dBest);
      }),
    );
  });

  it("matchPalette finds the transparent char and treats low-alpha entries as transparent", () => {
    const m = matchPalette({ name: "p", entries: [{ char: ".", color: "transparent" }, { char: "k", color: "#000000" }, { char: "x", color: "#ffffff00" }] });
    expect(m.transparent).toBe(".");
    expect(m.chars).toEqual(["k"]);
  });
});

describe("new palettes from an image (R5.1)", () => {
  it("names the darkest color k and the lightest w, adds . for transparency, and gives every color its own character", () => {
    const colors = [packOpaque(200, 50, 60), packOpaque(0, 0, 0), packOpaque(255, 255, 255), packOpaque(10, 200, 10)];
    const spec = paletteFromColors("ghost", colors, true);
    expect(spec.entries[0]).toEqual({ char: ".", color: "transparent" });
    expect(spec.entries.find((e) => e.color === "#000000")!.char).toBe("k");
    expect(spec.entries.find((e) => e.color === "#ffffff")!.char).toBe("w");
    expect(new Set(spec.entries.map((e) => e.char)).size).toBe(spec.entries.length);
    expect(paletteFromColors("x", colors, false).entries[0]!.char).not.toBe(".");
    expect(paletteFromColors("x", [], false).entries).toEqual([]);
    expect(paletteFromColors("x", [packOpaque(5, 5, 5)], false).entries).toEqual([{ char: "k", color: "#050505" }]);
  });

  it("property: up to 64 colors always get distinct characters that the .grd syntax allows", () => {
    fc.assert(
      fc.property(fc.array(rgb, { minLength: 1, maxLength: 64 }), fc.boolean(), (cs, alpha) => {
        const unique = [...new Set(cs.map(pack))];
        const spec = paletteFromColors("p", unique, alpha);
        const chars = spec.entries.map((e) => e.char);
        expect(new Set(chars).size).toBe(chars.length);
        expect(spec.entries.length).toBe(unique.length + (alpha ? 1 : 0));
        for (const ch of chars) {
          expect(ch.length).toBe(1);
          expect("{}#\"/- ".includes(ch)).toBe(false);
        }
      }),
    );
  });
});

describe("quantizing (R5.1)", () => {
  const spec = { name: "p", entries: [{ char: ".", color: "transparent" }, { char: "k", color: "#000000" }, { char: "w", color: "#ffffff" }, { char: "r", color: "#ff0000" }] };

  it("keeps exact colors, maps others to the nearest, and turns low alpha into the transparent char", () => {
    const px = rgbaOf([[[0, 0, 0, 255], [255, 255, 255, 255], [250, 10, 10, 255], [3, 3, 3, 255]], [[9, 9, 9, 0], [200, 200, 200, 255], [255, 0, 0, 127], [255, 0, 0, 128]]]);
    const q = quantizeImage(px, 4, 2, matchPalette(spec));
    expect(q.rows).toEqual(["kwrk", ".w.r"]);
    // The pixels that were not in the palette: the near red, the near black, and the light gray.
    expect(q.changed).toBe(3);
  });

  it("without a transparent char, transparent pixels take the darkest color", () => {
    const noClear = { name: "p", entries: [{ char: "k", color: "#101010" }, { char: "w", color: "#ffffff" }] };
    expect(quantizeImage(rgbaOf([[[0, 0, 0, 0]]]), 1, 1, matchPalette(noClear)).rows).toEqual(["k"]);
  });

  it("lists unique colors in order of first appearance and says whether there is transparency", () => {
    const a = rgbaOf([[[1, 1, 1, 255], [2, 2, 2, 255], [1, 1, 1, 255]]]);
    const b = rgbaOf([[[3, 3, 3, 255], [0, 0, 0, 0]]]);
    const u = uniqueColors([a, b]);
    expect(u.colors.map(hexOf)).toEqual(["#010101", "#020202", "#030303"]);
    expect(u.hasAlpha).toBe(true);
    expect(uniqueColors([a]).hasAlpha).toBe(false);
  });

  it("property: every output character is in the palette, rows have the width, and an image of palette colors is unchanged", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 9 }), fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 81 * 4, maxLength: 81 * 4 }), (w, h, bytes) => {
        const rgba = Uint8Array.from(bytes.slice(0, w * h * 4));
        const q = quantizeImage(rgba, w, h, matchPalette(spec));
        expect(q.rows).toHaveLength(h);
        for (const row of q.rows) {
          expect(row).toHaveLength(w);
          for (const ch of row) expect(".kwr".includes(ch)).toBe(true);
        }
        // Quantizing the palette's own picture of the result changes nothing.
        const again = Uint8Array.from([...q.rows.join("")].flatMap((ch) => ({ ".": [0, 0, 0, 0], k: [0, 0, 0, 255], w: [255, 255, 255, 255], r: [255, 0, 0, 255] })[ch as "."]!));
        const q2 = quantizeImage(again, w, h, matchPalette(spec));
        expect(q2.rows).toEqual(q.rows);
        expect(q2.changed).toBe(0);
      }),
    );
  });
});
