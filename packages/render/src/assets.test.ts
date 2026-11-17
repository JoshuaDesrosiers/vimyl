import { readFileSync } from "node:fs";
import fc from "fast-check";
import { parse } from "@griddle/lang";
import { describe, expect, it } from "vitest";
import { RenderAssets } from "./assets";
import { buildAssetsData } from "./build-assets";
import { LUT_WIDTH } from "./backend";
import { packRGBA, parseColor } from "./color";
import { miteChars, MITE_H, MITE_W, miteGlyphPixels } from "./mite";
import { fakeCanvas2D, fakeWebGL2 } from "./test-fakes";

const hud = readFileSync(new URL("../../../examples/hud.grd", import.meta.url), "utf8");
const build = (src: string) => {
  const { file } = parse(src);
  const r = buildAssetsData(file);
  return { ...r, assets: new RenderAssets(r.data) };
};

describe("color", () => {
  it("parses #rrggbb, #rrggbbaa and transparent; alpha is binary", () => {
    expect(parseColor("#1a1c2c")).toBe(packRGBA(0x1a, 0x1c, 0x2c, 255));
    expect(parseColor("#ff000080")).toBe(packRGBA(255, 0, 0, 255));
    expect(parseColor("#ff00007f")).toBe(0);
    expect(parseColor("transparent")).toBe(0);
    for (const bad of ["red", "#12345", "#gggggg", "", "#1234567"]) expect(parseColor(bad)).toBeNull();
  });
});

describe("buildAssetsData on examples/hud.grd (R2.1)", () => {
  const { data, diagnostics, assets } = build(hud);

  it("builds with no diagnostics", () => {
    expect(diagnostics).toEqual([]);
  });

  it("packs every sprite frame into one atlas, with the palette index of each pixel", () => {
    const ghost = assets.sprite("ghost")!;
    expect([ghost.w, ghost.h, ghost.frameCount, ghost.fps]).toEqual([12, 12, 2, 4]);
    const k = 1; // first opaque palette entry
    const [fx, fy] = [ghost.frames[0]!, ghost.frames[1]!];
    expect(assets.atlas.get(fx + 4, fy)).toBe(k); // "....kkkk...." row 0
    expect(assets.atlas.get(fx, fy)).toBe(0);
    const [gx, gy] = [ghost.frames[2]!, ghost.frames[3]!];
    expect(assets.atlas.get(gx + 3, gy + 10)).not.toBe(assets.atlas.get(fx + 3, fy + 10));
  });

  it("keeps one palette row per palette, index 0 transparent", () => {
    expect(data.palettes.map((p) => p.name)).toEqual(["sweetie"]);
    const row = assets.lutRow(0);
    expect(row[0]).toBe(0);
    expect(row[1]).toBe(parseColor("#1a1c2c"));
    expect(row[9]).toBe(parseColor("#73eff7"));
    expect(row[10]).toBe(0);
  });

  it("resolves palette chars to slot and index; the artboard palette wins", () => {
    expect(assets.colorOf("k".charCodeAt(0))).toBe((0 << 8) | 1);
    expect(assets.colorOf("c".charCodeAt(0))).toBe(9);
    expect(assets.colorOf(".".charCodeAt(0))).toBe(0);
    expect(assets.colorOf("Z".charCodeAt(0))).toBe(-1);
  });

  it("knows the artboard background, nine-slice rules, the brightest and the darkest color", () => {
    expect(assets.backgroundOf("Hud")).toBe(parseColor("#1a1c2c"));
    expect(assets.backgroundOf("Nope")).toBe(0);
    expect(assets.nineSlices.get("panel")).toEqual({ top: 2, right: 2, bottom: 2, left: 2, tile: false });
    expect(assets.lutRow(0)[assets.defaultColor & 255]).toBe(parseColor("#f4f4f4"));
    expect(assets.darkest).toBe(parseColor("#1a1c2c"));
  });

  it("stores the bitmap font glyphs in the atlas", () => {
    const f = assets.font;
    for (const ch of ["A", "0", "!", "?", "%"]) {
      const g = f.glyph(ch.charCodeAt(0));
      const px = miteGlyphPixels(ch);
      for (let y = 0; y < MITE_H; y++) for (let x = 0; x < MITE_W; x++) expect(assets.atlas.get(f.x + g * f.glyphW + x, f.y + y)).toBe(px[y * MITE_W + x]);
    }
    expect(f.glyph("a".charCodeAt(0))).toBe(f.glyph("A".charCodeAt(0)));
    expect(f.glyph("~".charCodeAt(0))).toBe(f.glyph("?".charCodeAt(0)));
    expect(f.glyph(0x2603)).toBe(f.glyph("?".charCodeAt(0)));
    expect(f.width("")).toBe(0);
    expect(f.width("ABC")).toBe(11);
    expect(miteChars().length).toBeGreaterThan(40);
  });

  it("is serializable: assets built from the same data are identical", () => {
    const again = new RenderAssets(data);
    expect(again.atlas.data).toEqual(assets.atlas.data);
    expect(again.lut).toEqual(assets.lut);
  });
});

describe("buildAssetsData problems are values", () => {
  it("reports a sprite with no palette, an external sprite and a bad palette color", () => {
    expect(build("griddle 1\nsprite lost 2x2 {\n  aa\n  aa\n}\n").diagnostics.map((d) => d.code)).toEqual(["render/no-palette"]);
    const ext = build('griddle 1\npalette p {\n  . transparent\n  a #010203\n}\nsprite ext 4x4 palette=p from "x.png"\n');
    expect(ext.diagnostics.map((d) => d.code)).toEqual(["render/sprite-external"]);
    expect(ext.data.sprites).toEqual([]);
    const { file } = parse("griddle 1\npalette p {\n  . transparent\n  a #010203\n}\n");
    const pal = file.decls[0]!;
    if (pal.kind === "palette") pal.entries[1]!.color = "#zzzzzz";
    expect(buildAssetsData(file).diagnostics.map((d) => d.code)).toEqual(["render/bad-color"]);
  });
  it("clamps a palette with more than 255 opaque colors", () => {
    const entries = Array.from({ length: 258 }, (_, i) => `  ${String.fromCharCode(0x4e00 + i)} #${(i + 1).toString(16).padStart(6, "0")}`).join("\n");
    const { diagnostics, data } = build(`griddle 1\npalette big {\n  . transparent\n${entries}\n}\n`);
    expect(diagnostics.some((d) => d.code === "render/palette-too-large")).toBe(true);
    expect(data.palettes[0]!.rgba[255]).not.toBe(0);
  });

  it("an empty file builds an empty but usable atlas", () => {
    const { assets, data } = build("griddle 1\n");
    expect(data.sprites).toEqual([]);
    expect(assets.slotCount).toBe(1);
    expect(assets.defaultColor).toBe(0);
    expect(assets.font.width("HI")).toBe(7);
  });
});

describe("property: sprite pixels survive packing", () => {
  it("every pixel of every frame lands in the atlas as its palette index", () => {
    const sprite = fc.record({
      w: fc.integer({ min: 1, max: 9 }),
      h: fc.integer({ min: 1, max: 9 }),
      frames: fc.integer({ min: 1, max: 3 }),
      seed: fc.array(fc.integer({ min: 0, max: 4 }), { minLength: 243, maxLength: 243 }),
    });
    fc.assert(
      fc.property(fc.array(sprite, { minLength: 1, maxLength: 6 }), (sprites) => {
        const chars = ".abcd";
        let src = "griddle 1\npalette p {\n  . transparent\n  a #010203\n  b #040506\n  c #070809\n  d #0a0b0c\n}\n";
        sprites.forEach((s, i) => {
          src += `sprite s${i} ${s.w}x${s.h} palette=p {\n`;
          for (let f = 0; f < s.frames; f++) {
            if (f > 0) src += "  ---\n";
            for (let y = 0; y < s.h; y++) {
              let row = "";
              for (let x = 0; x < s.w; x++) row += chars.charAt(s.seed[(f * 81 + y * 9 + x) % 243]!);
              src += `  ${row}\n`;
            }
          }
          src += "}\n";
        });
        const { assets, diagnostics } = build(src);
        expect(diagnostics).toEqual([]);
        sprites.forEach((s, i) => {
          const e = assets.sprite(`s${i}`)!;
          expect(e.frameCount).toBe(s.frames);
          for (let f = 0; f < s.frames; f++) {
            for (let y = 0; y < s.h; y++) {
              for (let x = 0; x < s.w; x++) {
                expect(assets.atlas.get(e.frames[f * 2]! + x, e.frames[f * 2 + 1]! + y)).toBe(s.seed[(f * 81 + y * 9 + x) % 243]!);
              }
            }
          }
        });
      }),
      { numRuns: 60 },
    );
  });
});

describe("palette swaps and painting (R2.2, R2.3)", () => {
  it("applyPreset re-colors by uploading only the LUT rows of the palettes it names", () => {
    const { assets } = build(hud);
    const { backend, gl } = fakeWebGL2();
    assets.upload(backend);
    const atlasUploads = gl.counts.texImage2D!;
    gl.resetCounts();
    assets.applyPreset(backend, { sweetie: { k: "#000000", w: "#ffffff" }, ghost_town: { k: "#123456" } });
    expect(gl.counts.texSubImage2D).toBe(1);
    expect(gl.counts.texImage2D ?? 0).toBe(0);
    expect(assets.lutRow(0)[1]).toBe(packRGBA(0, 0, 0, 255));
    expect(assets.lutRow(0)[5]).toBe(packRGBA(255, 255, 255, 255));
    expect(atlasUploads).toBeGreaterThan(0);
  });

  it("ignores unknown chars and transparent entries, and resetPalettes restores the originals", () => {
    const { assets } = build(hud);
    const { backend } = fakeCanvas2D();
    assets.upload(backend);
    const original = assets.lut.slice();
    assets.recolor(backend, "sweetie", { "?": "#ffffff", ".": "#ffffff", k: "nonsense" });
    expect(assets.lut).toEqual(original);
    assets.recolor(backend, "sweetie", { k: "#010101" });
    expect(assets.lut).not.toEqual(original);
    assets.resetPalettes(backend);
    expect(assets.lut).toEqual(original);
  });

  it("paint updates one texel on the GPU and in the CPU atlas", () => {
    const { assets } = build(hud);
    const { backend, gl } = fakeWebGL2();
    assets.upload(backend);
    gl.resetCounts();
    const g = assets.sprite("ghost")!;
    expect(assets.paint(backend, "ghost", 1, 3, 4, 7)).toBe(true);
    expect(gl.counts.texSubImage2D).toBe(1);
    expect(assets.atlas.get(g.frames[2]! + 3, g.frames[3]! + 4)).toBe(7);
    expect(assets.paint(backend, "ghost", 2, 0, 0, 1)).toBe(false);
    expect(assets.paint(backend, "ghost", 0, 12, 0, 1)).toBe(false);
    expect(assets.paint(backend, "nothing", 0, 0, 0, 1)).toBe(false);
  });

  it("uploads every LUT row at LUT_WIDTH", () => {
    const { assets } = build(hud);
    expect(assets.lut.length).toBe(LUT_WIDTH * assets.slotCount);
    expect(assets.lutRow(99)).toBe(assets.lutRow(0));
  });
});
