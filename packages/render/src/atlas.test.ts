import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { nextPow2, ShelfAtlas, type Region } from "./atlas-packer";

const overlaps = (a: Region, b: Region): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("IndexAtlas (R2.1)", () => {
  it("places a region and keeps its pixels", () => {
    const atlas = new ShelfAtlas(16, 4);
    const r = atlas.add(3, 2, Uint8Array.of(1, 2, 3, 4, 5, 6))!;
    expect([r.x, r.y, r.w, r.h]).toEqual([0, 0, 3, 2]);
    expect(atlas.get(r.x + 2, r.y + 1)).toBe(6);
    expect(atlas.get(r.x + 3, r.y)).toBe(0);
  });

  it("rejects rectangles wider than the atlas or empty", () => {
    const atlas = new ShelfAtlas(8);
    expect(atlas.add(9, 1)).toBeNull();
    expect(atlas.add(0, 4)).toBeNull();
    expect(atlas.add(4, 0)).toBeNull();
  });

  it("grows by doubling and bumps the version", () => {
    const atlas = new ShelfAtlas(8, 4);
    atlas.add(8, 4, new Uint8Array(32).fill(7));
    expect(atlas.version).toBe(0);
    atlas.add(8, 4, new Uint8Array(32).fill(9));
    expect(atlas.height).toBe(8);
    expect(atlas.version).toBe(1);
    expect(atlas.get(0, 0)).toBe(7);
    expect(atlas.get(7, 7)).toBe(9);
  });

  it("patch writes one texel and clips what is outside", () => {
    const atlas = new ShelfAtlas(4, 4);
    atlas.patch(2, 1, 1, 1, Uint8Array.of(5));
    expect(atlas.get(2, 1)).toBe(5);
    atlas.patch(3, 3, 2, 2, Uint8Array.of(1, 2, 3, 4));
    expect(atlas.get(3, 3)).toBe(1);
    expect(atlas.data.reduce((a, b) => a + b, 0)).toBe(6);
  });

  it("reuses shelf space: a short rectangle goes beside a tall one", () => {
    const atlas = new ShelfAtlas(10, 4);
    const a = atlas.add(4, 6)!;
    const b = atlas.add(4, 3)!;
    expect(b.y).toBe(a.y);
    expect(b.x).toBe(4);
  });

  it("nextPow2", () => {
    expect([1, 2, 3, 5, 64, 65].map(nextPow2)).toEqual([1, 2, 4, 8, 64, 128]);
  });
});

describe("property: shelf packing", () => {
  const sizes = fc.array(fc.record({ w: fc.integer({ min: 1, max: 40 }), h: fc.integer({ min: 1, max: 30 }) }), { minLength: 1, maxLength: 80 });

  it("regions stay inside the atlas and never overlap", () => {
    fc.assert(
      fc.property(sizes, (list) => {
        const atlas = new ShelfAtlas(64, 8);
        const placed: Region[] = [];
        for (const s of list) {
          const r = atlas.add(s.w, s.h);
          expect(r).not.toBeNull();
          placed.push(r!);
        }
        for (let i = 0; i < placed.length; i++) {
          const r = placed[i]!;
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w).toBeLessThanOrEqual(atlas.width);
          expect(r.y + r.h).toBeLessThanOrEqual(atlas.height);
          for (let j = 0; j < i; j++) expect(overlaps(r, placed[j]!)).toBe(false);
        }
      }),
    );
  });

  it("every region keeps its own pixels after later regions (and growth)", () => {
    fc.assert(
      fc.property(sizes, (list) => {
        const atlas = new ShelfAtlas(64, 4);
        const placed = list.map((s, i) => {
          const px = new Uint8Array(s.w * s.h).fill((i % 250) + 1);
          return { r: atlas.add(s.w, s.h, px)!, v: (i % 250) + 1 };
        });
        for (const { r, v } of placed) {
          for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) expect(atlas.get(r.x + x, r.y + y)).toBe(v);
        }
      }),
    );
  });
});
