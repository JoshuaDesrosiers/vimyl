import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DrawList } from "./draw-list";
import { MAX_PIECES, PIECE_STRIDE, expandNineSlice, type NineSliceRule } from "./nine-slice";
import { frameOf, mapAxis, paintTarget, stretchAxis, type PaintSurface } from "./paint-map";
import { rasterize } from "./raster";

/** A source sprite whose texel `(x, y)` holds the unique index `y * w + x + 1`, and a LUT that shows the index as the color. */
function identityLut(): Uint32Array {
  const lut = new Uint32Array(256);
  for (let i = 1; i < 256; i++) lut[i] = (0xff000000 | i) >>> 0;
  return lut;
}

const FRAME_X = 3;
const FRAME_Y = 2;
const ATLAS_W = 32;

function atlasOf(w: number, h: number): Uint8Array {
  const atlas = new Uint8Array(ATLAS_W * 24);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) atlas[(FRAME_Y + y) * ATLAS_W + FRAME_X + x] = y * w + x + 1;
  return atlas;
}

/** Draws the surface the way `SceneRenderer` does and returns the artboard (`0` is nothing drawn, else the texel index). */
function render(s: PaintSurface, board: { w: number; h: number }): Uint8Array {
  const list = new DrawList();
  if (s.kind === "nineslice" && s.rule !== null) {
    const buf = new Float32Array(MAX_PIECES * PIECE_STRIDE);
    const n = expandNineSlice(buf, s.rule, s.srcW, s.srcH, s.w, s.h);
    for (let i = 0; i < n; i++) {
      const o = i * PIECE_STRIDE;
      list.push(s.x + buf[o]!, s.y + buf[o + 1]!, buf[o + 2]!, buf[o + 3]!, FRAME_X + buf[o + 4]!, FRAME_Y + buf[o + 5]!, buf[o + 6]!, buf[o + 7]!, 0, buf[o + 8]!);
    }
  } else {
    // A sprite is drawn 1:1, a nine-slice without a rule and a progress fill are stretched over their box.
    list.push(s.x, s.y, s.w, s.h, FRAME_X, FRAME_Y, s.srcW, s.srcH, 0, 0);
  }
  const out = new Uint32Array(board.w * board.h);
  rasterize(list, atlasOf(s.srcW, s.srcH), ATLAS_W, identityLut(), out, board.w, board.h);
  return Uint8Array.from(out, (c) => c & 255);
}

const surface = (kind: PaintSurface["kind"], over: Partial<PaintSurface> = {}): PaintSurface => ({
  kind,
  sprite: "s",
  frame: 0,
  frameCount: 1,
  srcW: 8,
  srcH: 8,
  x: 0,
  y: 0,
  w: 8,
  h: 8,
  rule: null,
  ...over,
});

/** For every pixel of the board: nothing drawn means no target, and a drawn texel is exactly the target's texel. */
function checkInverse(s: PaintSurface, board: { w: number; h: number }): void {
  const drawn = render(s, board);
  const wrong: string[] = [];
  for (let y = 0; y < board.h; y++) {
    for (let x = 0; x < board.w; x++) {
      const t = paintTarget(s, x, y);
      const shown = drawn[y * board.w + x]!;
      if (shown === 0 ? t !== null : t === null || t.sy * s.srcW + t.sx + 1 !== shown) wrong.push(`${x},${y}: drawn ${shown}, target ${t === null ? "none" : `${t.sx},${t.sy}`}`);
    }
  }
  expect(wrong.slice(0, 5)).toEqual([]);
}

const ruleArb = fc.record({ top: fc.integer({ min: 0, max: 5 }), right: fc.integer({ min: 0, max: 5 }), bottom: fc.integer({ min: 0, max: 5 }), left: fc.integer({ min: 0, max: 5 }), tile: fc.boolean() });

describe("mapAxis (R2.2)", () => {
  it("maps corners 1:1, stretches the middle and tiles by modulo", () => {
    expect(mapAxis(0, 20, 8, 2, 2, false)).toBe(0);
    expect(mapAxis(1, 20, 8, 2, 2, false)).toBe(1);
    expect(mapAxis(18, 20, 8, 2, 2, false)).toBe(6);
    expect(mapAxis(19, 20, 8, 2, 2, false)).toBe(7);
    // 16 middle pixels show 4 source pixels: each source pixel covers 4 destination pixels.
    expect([2, 5, 6, 9, 10, 13, 14, 17].map((v) => mapAxis(v, 20, 8, 2, 2, false))).toEqual([2, 2, 3, 3, 4, 4, 5, 5]);
    expect([2, 3, 4, 5, 6, 7].map((v) => mapAxis(v, 20, 8, 2, 2, true))).toEqual([2, 3, 4, 5, 2, 3]);
  });

  it("is -1 outside the drawn range, and where the source has no middle", () => {
    expect(mapAxis(-1, 20, 8, 2, 2, false)).toBe(-1);
    expect(mapAxis(20, 20, 8, 2, 2, false)).toBe(-1);
    expect(mapAxis(4, 20, 4, 2, 2, false)).toBe(-1);
    expect(mapAxis(0, 20, 0, 0, 0, false)).toBe(-1);
  });

  it("crops, never scales, corners when the target is smaller than the insets", () => {
    expect([0, 1, 2].map((v) => mapAxis(v, 3, 8, 2, 2, false))).toEqual([0, 1, 7]);
    expect([0, 1].map((v) => mapAxis(v, 2, 8, 2, 2, false))).toEqual([0, 1]);
  });

  it("stretchAxis is the identity at equal size and samples the pixel center otherwise", () => {
    expect(stretchAxis(5, 9, 9)).toBe(5);
    expect([0, 1, 2, 3].map((d) => stretchAxis(d, 4, 2))).toEqual([0, 0, 1, 1]);
    expect(stretchAxis(0, 52, 1)).toBe(0);
    expect(stretchAxis(51, 52, 1)).toBe(0);
  });

  it("property: the mapped texel is inside the source, and corners keep their order", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 40 }), fc.integer({ min: 1, max: 15 }), fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0, max: 6 }), fc.boolean(), (drawn, src, a, b, tile) => {
        let last = -1;
        for (let v = 0; v < drawn; v++) {
          const s = mapAxis(v, drawn, src, a, b, tile);
          expect(s).toBeLessThan(src);
          if (s < 0) continue;
          // Within the leading band the source advances with the destination, one for one.
          if (v < Math.min(a, drawn)) expect(s).toBe(v);
          last = s;
        }
        expect(last).toBeLessThan(src);
      }),
    );
  });
});

describe("paintTarget inverts the renderer (R2.2, design property)", () => {
  it("property: nine-slice, every drawn pixel maps to the texel the rasterizer drew", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 15 }), fc.integer({ min: 1, max: 15 }), fc.integer({ min: 1, max: 40 }), fc.integer({ min: 1, max: 30 }), ruleArb, fc.integer({ min: -3, max: 3 }), fc.integer({ min: -3, max: 3 }), (srcW, srcH, w, h, rule, ox, oy) => {
        const fit = (a: number, b: number, size: number): [number, number] => [Math.min(a, size), Math.min(b, size - Math.min(a, size))];
        const [left, right] = fit(rule.left, rule.right, srcW);
        const [top, bottom] = fit(rule.top, rule.bottom, srcH);
        const s = surface("nineslice", { srcW, srcH, w, h, x: 4 + ox, y: 4 + oy, rule: { top, right, bottom, left, tile: rule.tile } });
        checkInverse(s, { w: 56, h: 44 });
      }),
      { numRuns: 120 },
    );
  });

  it("property: a nine-slice without a rule and a progress fill stretch the whole sprite", () => {
    fc.assert(
      fc.property(fc.constantFrom<"nineslice" | "progress">("nineslice", "progress"), fc.integer({ min: 1, max: 15 }), fc.integer({ min: 1, max: 15 }), fc.integer({ min: 1, max: 40 }), fc.integer({ min: 1, max: 30 }), (kind, srcW, srcH, w, h) => {
        checkInverse(surface(kind, { srcW, srcH, w, h, x: 5, y: 3 }), { w: 56, h: 44 });
      }),
      { numRuns: 80 },
    );
  });

  it("property: a sprite is drawn 1:1, whatever its frame value is", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 15 }), fc.integer({ min: 1, max: 15 }), fc.double({ min: -50, max: 50, noNaN: true }), fc.integer({ min: 1, max: 5 }), (srcW, srcH, frame, frameCount) => {
        const s = surface("sprite", { srcW, srcH, w: srcW, h: srcH, x: 7, y: 9, frame, frameCount });
        checkInverse(s, { w: 40, h: 40 });
        expect(paintTarget(s, 7, 9)!.frame).toBe(frameOf(frame, frameCount));
      }),
    );
  });

  it("the HUD's panel: corners 1:1, a stretched pixel is one source texel, so painting it updates the whole band", () => {
    const rule: NineSliceRule = { top: 2, right: 2, bottom: 2, left: 2, tile: false };
    const s = surface("nineslice", { sprite: "panel", w: 62, h: 20, x: 28, y: 6, rule });
    expect(paintTarget(s, 28, 6)).toEqual({ sprite: "panel", frame: 0, sx: 0, sy: 0 });
    expect(paintTarget(s, 89, 25)).toEqual({ sprite: "panel", frame: 0, sx: 7, sy: 7 });
    // Every pixel of the 58-wide top edge maps to the 4-wide source edge: 58 pixels, one of four columns each.
    const cols = new Set<number>();
    for (let x = 30; x < 88; x++) cols.add(paintTarget(s, x, 6)!.sx);
    expect([...cols].sort()).toEqual([2, 3, 4, 5]);
  });

  it("is null outside the surface", () => {
    const s = surface("sprite", { x: 10, y: 10 });
    expect(paintTarget(s, 9, 10)).toBeNull();
    expect(paintTarget(s, 18, 10)).toBeNull();
    expect(paintTarget(s, 10, 18)).toBeNull();
    expect(paintTarget(surface("progress", { w: 0 }), 0, 0)).toBeNull();
  });
});

describe("frameOf", () => {
  it("wraps like the renderer", () => {
    expect(frameOf(0, 1)).toBe(0);
    expect(frameOf(5.7, 2)).toBe(1);
    expect(frameOf(-1, 3)).toBe(2);
    expect(frameOf(Number.NaN, 4)).toBe(0);
    expect(frameOf(Number.POSITIVE_INFINITY, 4)).toBe(0);
  });

  it("property: always a valid frame index", () => {
    fc.assert(fc.property(fc.double({ noNaN: false }), fc.integer({ min: 1, max: 20 }), (f, n) => {
      const r = frameOf(f, n);
      expect(Number.isInteger(r) && r >= 0 && r < n).toBe(true);
    }));
  });
});
