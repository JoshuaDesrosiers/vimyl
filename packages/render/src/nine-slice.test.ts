import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FLAG } from "./draw-list";
import { MAX_PIECES, NineSliceCache, PIECE_STRIDE, expandNineSlice, type NineSliceRule } from "./nine-slice";

const out = (): Float32Array => new Float32Array(MAX_PIECES * PIECE_STRIDE);
const rule = (n: number, tile = false): NineSliceRule => ({ top: n, right: n, bottom: n, left: n, tile });

interface Piece {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  flags: number;
}

function pieces(buf: Float32Array, n: number): Piece[] {
  const list: Piece[] = [];
  for (let i = 0; i < n; i++) {
    const o = i * PIECE_STRIDE;
    list.push({ dx: buf[o]!, dy: buf[o + 1]!, dw: buf[o + 2]!, dh: buf[o + 3]!, sx: buf[o + 4]!, sy: buf[o + 5]!, sw: buf[o + 6]!, sh: buf[o + 7]!, flags: buf[o + 8]! });
  }
  return list;
}

describe("nine-slice expansion (R3.2)", () => {
  it("expands to nine pieces with 1:1 corners", () => {
    const buf = out();
    const list = pieces(buf, expandNineSlice(buf, rule(2), 8, 8, 62, 20));
    expect(list).toHaveLength(9);
    const corners = list.filter((p) => (p.dx === 0 || p.dx === 60) && (p.dy === 0 || p.dy === 18));
    expect(corners).toHaveLength(4);
    for (const c of corners) expect([c.dw, c.dh, c.sw, c.sh]).toEqual([2, 2, 2, 2]);
    const center = list.find((p) => p.dx === 2 && p.dy === 2)!;
    expect([center.dw, center.dh, center.sw, center.sh]).toEqual([58, 16, 4, 4]);
    expect(center.flags).toBe(0);
  });

  it("tile mode flags edges and center, never corners", () => {
    const buf = out();
    const list = pieces(buf, expandNineSlice(buf, rule(1, true), 6, 6, 20, 20));
    for (const p of list) {
      const corner = (p.dx === 0 || p.dx === 19) && (p.dy === 0 || p.dy === 19);
      expect(p.flags).toBe(corner ? 0 : FLAG.TILE_X | FLAG.TILE_Y);
    }
  });

  it("crops corners instead of scaling them when the target is smaller than the insets", () => {
    const buf = out();
    const list = pieces(buf, expandNineSlice(buf, rule(2), 8, 8, 3, 3));
    for (const p of list) expect([p.dw, p.dh]).toEqual([p.sw, p.sh]);
    expect(list.reduce((a, p) => a + p.dw * p.dh, 0)).toBe(9);
  });

  it("skips the middle when the source has none", () => {
    const buf = out();
    const list = pieces(buf, expandNineSlice(buf, { top: 0, right: 4, bottom: 0, left: 4, tile: false }, 8, 4, 20, 4));
    expect(list).toHaveLength(2);
  });

  it("the cache recomputes only when sprite or size change", () => {
    const cache = new NineSliceCache();
    const r = rule(2);
    const a = cache.get(3, 0, r, 8, 8, 30, 10);
    cache.get(3, 0, r, 8, 8, 30, 10);
    cache.get(3, 0, r, 8, 8, 30, 10);
    expect(cache.computed).toBe(1);
    cache.get(3, 0, r, 8, 8, 31, 10);
    expect(cache.computed).toBe(2);
    cache.get(3, 1, r, 8, 8, 31, 10);
    expect(cache.computed).toBe(3);
    cache.get(4, 0, r, 8, 8, 31, 10);
    expect(cache.computed).toBe(4);
    expect(a.count).toBe(9);
    cache.clear();
    cache.get(3, 0, r, 8, 8, 31, 10);
    expect(cache.computed).toBe(5);
  });
});

describe("property: nine-slice", () => {
  const input = fc
    .record({
      sw: fc.integer({ min: 3, max: 40 }),
      sh: fc.integer({ min: 3, max: 40 }),
      dw: fc.integer({ min: 1, max: 200 }),
      dh: fc.integer({ min: 1, max: 200 }),
      tile: fc.boolean(),
      t: fc.nat(20),
      r: fc.nat(20),
      b: fc.nat(20),
      l: fc.nat(20),
    })
    .filter((v) => v.l + v.r < v.sw && v.t + v.b < v.sh);

  it("the pieces tile the requested size exactly: area equals dw*dh, no overlap, all inside", () => {
    fc.assert(
      fc.property(input, (v) => {
        const buf = out();
        const list = pieces(buf, expandNineSlice(buf, { top: v.t, right: v.r, bottom: v.b, left: v.l, tile: v.tile }, v.sw, v.sh, v.dw, v.dh));
        expect(list.reduce((a, p) => a + p.dw * p.dh, 0)).toBe(v.dw * v.dh);
        for (const p of list) {
          expect(p.dx).toBeGreaterThanOrEqual(0);
          expect(p.dy).toBeGreaterThanOrEqual(0);
          expect(p.dx + p.dw).toBeLessThanOrEqual(v.dw);
          expect(p.dy + p.dh).toBeLessThanOrEqual(v.dh);
          expect(p.sx + p.sw).toBeLessThanOrEqual(v.sw);
          expect(p.sy + p.sh).toBeLessThanOrEqual(v.sh);
        }
        for (let i = 0; i < list.length; i++) {
          for (let j = 0; j < i; j++) {
            const a = list[i]!;
            const c = list[j]!;
            const overlap = a.dx < c.dx + c.dw && c.dx < a.dx + a.dw && a.dy < c.dy + c.dh && c.dy < a.dy + a.dh;
            expect(overlap).toBe(false);
          }
        }
      }),
    );
  });

  it("corners are never scaled: when the target is big enough they draw 1:1", () => {
    fc.assert(
      fc.property(
        input.filter((v) => v.dw > v.l + v.r && v.dh > v.t + v.b),
        (v) => {
          const buf = out();
          const list = pieces(buf, expandNineSlice(buf, { top: v.t, right: v.r, bottom: v.b, left: v.l, tile: v.tile }, v.sw, v.sh, v.dw, v.dh));
          const at = (dx: number, dy: number): Piece | undefined => list.find((p) => p.dx === dx && p.dy === dy);
          const corners: [Piece | undefined, number, number, number, number][] = [
            [at(0, 0), v.l, v.t, 0, 0],
            [at(v.dw - v.r, 0), v.r, v.t, v.sw - v.r, 0],
            [at(0, v.dh - v.b), v.l, v.b, 0, v.sh - v.b],
            [at(v.dw - v.r, v.dh - v.b), v.r, v.b, v.sw - v.r, v.sh - v.b],
          ];
          for (const [p, w, h, sx, sy] of corners) {
            if (w === 0 || h === 0) continue;
            expect(p).toBeDefined();
            expect([p!.dw, p!.dh, p!.sw, p!.sh, p!.sx, p!.sy, p!.flags]).toEqual([w, h, w, h, sx, sy, 0]);
          }
        },
      ),
    );
  });
});