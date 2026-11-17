import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LUT_WIDTH } from "./backend";
import { DrawList, FLAG, STRIDE, colorBits } from "./draw-list";
import { rasterize } from "./raster";

const AW = 16;
const AH = 16;

/** An independent, deliberately naive per-pixel evaluation of the documented semantics (float math). */
function reference(list: DrawList, atlas: Uint8Array, lut: Uint32Array, clear: number, w: number, h: number): Uint32Array {
  const out = new Uint32Array(w * h).fill(clear);
  for (let n = 0; n < list.count; n++) {
    const [qx, qy, qw, qh, u, v, uw, vh, slot, flags] = Array.from(list.data.subarray(n * STRIDE, n * STRIDE + STRIDE)) as [
      number, number, number, number, number, number, number, number, number, number,
    ];
    const over = (flags >> 8) & 255;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x < qx || y < qy || x >= qx + qw || y >= qy + qh) continue;
        let dx = x - qx;
        let dy = y - qy;
        let index: number;
        if (flags & FLAG.SOLID) index = over;
        else {
          if (flags & FLAG.FLIP_X) dx = qw - 1 - dx;
          if (flags & FLAG.FLIP_Y) dy = qh - 1 - dy;
          const sx = flags & FLAG.TILE_X ? dx % uw : Math.floor(((dx + 0.5) * uw) / qw);
          const sy = flags & FLAG.TILE_Y ? dy % vh : Math.floor(((dy + 0.5) * vh) / qh);
          index = atlas[(v + sy) * AW + (u + sx)]!;
          if (index === 0) continue;
          if (flags & FLAG.MASK) index = over;
        }
        const c = lut[slot * LUT_WIDTH + index]!;
        if (c >>> 24 !== 0) out[y * w + x] = c;
      }
    }
  }
  return out;
}

const atlasArb = fc.uint8Array({ minLength: AW * AH, maxLength: AW * AH }).map((a) => a.map((v) => v % 6));
const lutArb = fc.uint32Array({ minLength: 2 * LUT_WIDTH, maxLength: 2 * LUT_WIDTH }).map((a) => a.map((v, i) => (i % LUT_WIDTH === 0 || v % 7 === 0 ? 0 : (v | 0xff000000) >>> 0)));

const instance = fc
  .record({
    x: fc.integer({ min: -20, max: 40 }),
    y: fc.integer({ min: -20, max: 40 }),
    w: fc.integer({ min: 1, max: 30 }),
    h: fc.integer({ min: 1, max: 30 }),
    u: fc.integer({ min: 0, max: AW - 1 }),
    v: fc.integer({ min: 0, max: AH - 1 }),
    uw: fc.integer({ min: 1, max: AW }),
    vh: fc.integer({ min: 1, max: AH }),
    slot: fc.integer({ min: 0, max: 1 }),
    bits: fc.integer({ min: 0, max: 63 }),
    over: fc.integer({ min: 0, max: 5 }),
  })
  .map((r) => ({ ...r, uw: Math.min(r.uw, AW - r.u), vh: Math.min(r.vh, AH - r.v) }));

describe("rasterize (the Canvas2D draw path)", () => {
  it("draws solid, sprite, mask, flip and tile quads", () => {
    const atlas = new Uint8Array(AW * AH);
    atlas.set([1, 2, 0, 3], 0);
    const lut = new Uint32Array(2 * LUT_WIDTH);
    lut.set([0, 0xff0000ff, 0xff00ff00, 0xffff0000], 0);
    const l = new DrawList();
    l.solid(0, 0, 2, 1, 0, 1);
    l.sprite(0, 2, 4, 1, 0, 0, 0, 0);
    l.sprite(0, 3, 4, 1, 0, 0, 0, FLAG.FLIP_X);
    l.mask(0, 4, 4, 1, 0, 0, 0, 2);
    l.push(0, 5, 8, 1, 0, 0, 4, 1, 0, FLAG.TILE_X);
    const out = new Uint32Array(8 * 6);
    rasterize(l, atlas, AW, lut, out, 8, 6);
    const row = (y: number): number[] => Array.from(out.subarray(y * 8, y * 8 + 8));
    expect(row(0).slice(0, 3)).toEqual([0xff0000ff, 0xff0000ff, 0]);
    expect(row(2).slice(0, 4)).toEqual([0xff0000ff, 0xff00ff00, 0, 0xffff0000]);
    expect(row(3).slice(0, 4)).toEqual([0xffff0000, 0, 0xff00ff00, 0xff0000ff]);
    expect(row(4).slice(0, 4)).toEqual([0xff00ff00, 0xff00ff00, 0, 0xff00ff00]);
    expect(row(5)).toEqual([0xff0000ff, 0xff00ff00, 0, 0xffff0000, 0xff0000ff, 0xff00ff00, 0, 0xffff0000]);
  });

  it("transparent LUT entries draw nothing, even solid", () => {
    const l = new DrawList();
    l.solid(0, 0, 4, 4, 0, 3);
    const out = new Uint32Array(16).fill(9);
    rasterize(l, new Uint8Array(AW * AH), AW, new Uint32Array(LUT_WIDTH), out, 4, 4);
    expect(out.every((v) => v === 9)).toBe(true);
  });

  it("matches the naive reference for random lists, clipped at any edge", () => {
    fc.assert(
      fc.property(atlasArb, lutArb, fc.array(instance, { maxLength: 12 }), fc.nat(), (atlas, lut, items, clearSeed) => {
        const list = new DrawList(2);
        for (const i of items) {
          const flags = i.bits | (i.bits & FLAG.SOLID || i.bits & FLAG.MASK ? colorBits(i.over) : 0);
          list.push(i.x, i.y, i.w, i.h, i.u, i.v, i.uw, i.vh, i.slot, flags);
        }
        const clear = clearSeed % 2 === 0 ? 0 : 0xff112233;
        const out = new Uint32Array(24 * 20).fill(clear);
        rasterize(list, atlas, AW, lut, out, 24, 20);
        expect(Array.from(out)).toEqual(Array.from(reference(list, atlas, lut, clear, 24, 20)));
      }),
      { numRuns: 300 },
    );
  });
});
