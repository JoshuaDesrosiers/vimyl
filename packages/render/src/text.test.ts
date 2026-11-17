/**
 * Text size and fonts (owner request, round 2): `size=<int>` is a whole-number glyph scale and `font=<name>` picks a declared bitmap font.
 * The Canvas2D CPU path is checked here against a reference (nearest-neighbor scaling of the size-1 picture); the browser run of the
 * `text-sizes` golden scene (`e2e/golden.spec.ts`) requires WebGL2 to produce the same bytes.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildAssetsData } from "./build-assets";
import { BitmapFont } from "./font";
import { fakeCanvas2D } from "./test-fakes";
import { loadForRender } from "./test-scenes";

const PAL = `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
}
font tiny 2x3 palette=p advance=3 {
  --- "A"
  w.
  ww
  w.
  --- "?"
  ww
  .w
  w.
}
`;

function draw(text: string, opts: string, w = 64, h = 40, body = ""): Uint32Array {
  const s = loadForRender(`${PAL}artboard T ${w}x${h} bg=k {\n  text t at 3,2 "${text}" color=w ${opts}\n${body}}\n`);
  const { backend } = fakeCanvas2D();
  s.assets.upload(backend);
  s.renderer.render(backend, s.scene, [], 1);
  const px = new Uint32Array(w * h);
  backend.readNative(px);
  return px;
}

/** Nearest-neighbor scale by `k` of the picture of a size-1 text at the origin of the size-k one. */
function scaled(px: Uint32Array, w: number, h: number, k: number, x0: number, y0: number): Uint32Array {
  const out = new Uint32Array(w * h);
  out.fill(px[0]!);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x0 + Math.floor((x - x0) / k);
      const sy = y0 + Math.floor((y - y0) / k);
      if (x >= x0 && y >= y0 && sx < w && sy < h) out[y * w + x] = px[sy * w + sx]!;
    }
  }
  return out;
}

describe("text size", () => {
  it("size=k draws the size-1 picture with every pixel a k x k block, for every scale and both fonts", () => {
    for (const font of ["", "font=tiny"]) {
      const one = draw("A?A", font);
      for (let k = 2; k <= 4; k++) {
        const big = draw("A?A", `${font} size=${k}`);
        expect(big, `${font || "mite"} size ${k}`).toEqual(scaled(one, 64, 40, k, 3, 2));
      }
    }
  });

  it("size 1 is the default and draws the same pixels as before the option existed", () => {
    expect(draw("HI 5", "size=1")).toEqual(draw("HI 5", ""));
  });

  it("a size of 3 makes the text 3 times as wide and as tall (width, height, advance)", () => {
    const s = loadForRender(`${PAL}artboard T 96x64 {\n  text t at 0,0 "ABC" size=3\n}\n`);
    const n = s.scene.find("t")!;
    const f = s.assets.fontOf(n.font);
    expect(n.fontSize).toBe(3);
    expect(f.width("ABC") * n.fontSize).toBe(3 * (3 * 4 - 1));
    expect(f.glyphH * n.fontSize).toBe(15);
  });

  it("centered and right-aligned text uses the scaled width, and a text box centers the scaled height", () => {
    const render = (extra: string): Uint32Array => {
      const s = loadForRender(`${PAL}artboard T 64x40 bg=k {\n  rect box at 0,0 size 64x40 fill=k {\n    text t "AAA" color=w ${extra}\n  }\n}\n`);
      const { backend } = fakeCanvas2D();
      s.assets.upload(backend);
      s.renderer.render(backend, s.scene, [], 1);
      const px = new Uint32Array(64 * 40);
      backend.readNative(px);
      return px;
    };
    const bounds = (px: Uint32Array): { x0: number; x1: number; y0: number; y1: number } => {
      const bg = px[0]!;
      let x0 = 99, x1 = -1, y0 = 99, y1 = -1;
      for (let y = 0; y < 40; y++) for (let x = 0; x < 64; x++) if (px[y * 64 + x] !== bg) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      return { x0, x1, y0, y1 };
    };
    const c = bounds(render("align center size=2"));
    // "AAA" at size 2: 2 * (3 * 4 - 1) = 22 px wide, 10 px tall, centered in 64x40.
    expect(c.x0).toBeGreaterThanOrEqual(21);
    expect(c.x1).toBeLessThanOrEqual(21 + 22 - 1);
    expect(c.y0).toBeGreaterThanOrEqual(15);
    expect(c.y1).toBeLessThanOrEqual(15 + 10 - 1);
    const r = bounds(render("align right size=2"));
    expect(r.x1).toBeLessThanOrEqual(63);
    expect(r.x1).toBeGreaterThanOrEqual(63 - 1);
  });

  it("any scale from 1 to 8 draws whole blocks (property): the picture equals the scaled size-1 picture", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 8 }), fc.stringMatching(/^[A-Z0-9 ?!]{1,4}$/), (k, text) => {
        const w = 110;
        const h = 60;
        const one = draw(text, "", w, h);
        expect(draw(text, `size=${k}`, w, h)).toEqual(scaled(one, w, h, k, 3, 2));
      }),
      { numRuns: 60 },
    );
  });
});

describe("fonts", () => {
  it("a declared font draws its own glyph shapes in the text color; the built-in font is the default", () => {
    const tiny = draw("A", "font=tiny", 8, 8);
    const mite = draw("A", "", 8, 8);
    expect(tiny).not.toEqual(mite);
    const ink = (px: Uint32Array): number => px.filter((p) => p !== px[0]).length;
    expect(ink(tiny)).toBe(4); // w. / ww / w. : 1 + 2 + 1
  });

  it("a name no font has draws with the built-in font", () => {
    expect(draw("A", "font=nope", 8, 8)).toEqual(draw("A", "", 8, 8));
    expect(draw("A", "font=mite", 8, 8)).toEqual(draw("A", "", 8, 8));
  });

  it("a char the font lacks draws its `?`, and a lowercase letter its capital when the font has no lowercase", () => {
    expect(draw("Z", "font=tiny", 8, 8)).toEqual(draw("?", "font=tiny", 8, 8));
    expect(draw("a", "font=tiny", 8, 8)).toEqual(draw("A", "font=tiny", 8, 8));
  });

  it("the advance of a font spaces its glyphs (3 px for tiny: two A glyphs start 3 px apart)", () => {
    const px = draw("AA", "font=tiny", 12, 8);
    const bg = px[0]!;
    // Row 1 of the glyph is "ww": ink at x = 3 and 4, then 6 and 7 (text at x 3, advance 3).
    const row = (y: number): number[] => [...px.slice(y * 12, y * 12 + 12)].map((p) => (p !== bg ? 1 : 0));
    expect(row(3)).toEqual([0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0]);
  });

  it("the atlas keeps every font strip apart: sprites and fonts never overwrite each other", () => {
    const { data } = buildAssetsData(loadForRender(`${PAL}sprite s 3x3 palette=p {\n  www\n  w.w\n  www\n}\nartboard T 8x8 {\n  sprite s at 0,0\n}\n`).file);
    expect(data.fonts).toHaveLength(1);
    const f = data.fonts![0]!;
    expect(f).toMatchObject({ name: "tiny", chars: "A?", glyphW: 2, glyphH: 3, advance: 3 });
    const s = data.sprites[0]!;
    const rect = (x: number, y: number, w: number, h: number): [number, number, number, number] => [x, y, x + w, y + h];
    const overlap = (a: number[], b: number[]): boolean => a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!;
    expect(overlap(rect(f.x, f.y, f.glyphW * f.chars.length, f.glyphH), rect(s.frames[0]!, s.frames[1]!, s.w, s.h))).toBe(false);
    expect(overlap(rect(f.x, f.y, 4, 3), rect(data.font.x, data.font.y, data.font.glyphW * data.font.chars.length, data.font.glyphH))).toBe(false);
  });

  it("BitmapFont.glyph: exact char first, then the capital of a lowercase letter, then `?`, then glyph 0", () => {
    const f = new BitmapFont({ name: "x", chars: "aB?", glyphW: 1, glyphH: 1, advance: 2, x: 0, y: 0 });
    expect(f.glyph(97)).toBe(0); // a has its own glyph
    expect(f.glyph(98)).toBe(1); // b folds to B
    expect(f.glyph(66)).toBe(1);
    expect(f.glyph(65)).toBe(2); // A is missing: `?`
    expect(f.glyph(300)).toBe(2);
    expect(new BitmapFont({ name: "y", chars: "ab", glyphW: 1, glyphH: 1, advance: 2, x: 0, y: 0 }).glyph(0x7a)).toBe(0); // no `?`: the first glyph
  });
});
