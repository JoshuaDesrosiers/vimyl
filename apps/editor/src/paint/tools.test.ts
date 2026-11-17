import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { floodFill } from "./fill";
import { Gesture, type GestureConfig, type Mapper } from "./gesture";
import type { Pt } from "./pixels";
import { line, plotMirrored, rect } from "./shapes";
import { SelectGesture, clearPixels, copyPixels, inRect, rectBetween, stampPixels } from "./select";
import { blank, code, gridFrom, rowsOf, strokeOn } from "./test-grid";

const identity: Mapper = (x, y, clamp) => {
  void clamp;
  return { x, y };
};

/** A mapper for a `w` x `h` sprite: outside is nothing (or clamped to the nearest pixel). */
const bounded =
  (w: number, h: number): Mapper =>
  (x, y, clamp) => {
    if (clamp) return { x: Math.min(w - 1, Math.max(0, x)), y: Math.min(h - 1, Math.max(0, y)) };
    return x < 0 || y < 0 || x >= w || y >= h ? null : { x, y };
  };

const cfg = (over: Partial<GestureConfig> = {}): GestureConfig => ({
  tool: "pencil",
  erase: false,
  color: code("k"),
  transparent: code("."),
  mirrorX: false,
  mirrorY: false,
  rectFilled: false,
  shift: false,
  last: null,
  ...over,
});

function points(fn: (plot: (x: number, y: number) => void) => void): string[] {
  const out: string[] = [];
  fn((x, y) => out.push(`${x},${y}`));
  return out;
}

describe("shapes (R1.1)", () => {
  it("Bresenham: both ends, no gaps, no pixel twice, either direction", () => {
    expect(points((p) => line(0, 0, 3, 1, p))).toEqual(["0,0", "1,0", "2,1", "3,1"]);
    expect(points((p) => line(2, 2, 2, 2, p))).toEqual(["2,2"]);
    expect(points((p) => line(3, 0, 0, 0, p))).toEqual(["3,0", "2,0", "1,0", "0,0"]);
    fc.assert(
      fc.property(fc.integer({ min: -20, max: 20 }), fc.integer({ min: -20, max: 20 }), fc.integer({ min: -20, max: 20 }), fc.integer({ min: -20, max: 20 }), (x0, y0, x1, y1) => {
        const p = points((plot) => line(x0, y0, x1, y1, plot));
        expect(p[0]).toBe(`${x0},${y0}`);
        expect(p[p.length - 1]).toBe(`${x1},${y1}`);
        expect(new Set(p).size).toBe(p.length);
        expect(p.length).toBe(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) + 1);
        // Each step moves at most one pixel in each direction.
        for (let i = 1; i < p.length; i++) {
          const [ax, ay] = p[i - 1]!.split(",").map(Number) as [number, number];
          const [bx, by] = p[i]!.split(",").map(Number) as [number, number];
          expect(Math.max(Math.abs(bx - ax), Math.abs(by - ay))).toBe(1);
        }
      }),
    );
  });

  it("rect: outline and filled, in any corner order", () => {
    expect(points((p) => rect(1, 1, 3, 3, false, p)).sort()).toEqual(["1,1", "1,2", "1,3", "2,1", "2,3", "3,1", "3,2", "3,3"]);
    expect(points((p) => rect(3, 3, 1, 1, true, p))).toHaveLength(9);
    expect(points((p) => rect(2, 2, 2, 2, false, p))).toEqual(["2,2"]);
    expect(points((p) => rect(0, 0, 0, 3, false, p))).toHaveLength(4);
  });

  it("mirrors across the middle, plotting an on-axis pixel once", () => {
    expect(points((p) => plotMirrored(4, 4, true, false, 1, 2, p)).sort()).toEqual(["1,2", "2,2"]);
    expect(points((p) => plotMirrored(5, 5, true, true, 2, 2, p))).toEqual(["2,2"]);
    expect(points((p) => plotMirrored(4, 4, true, true, 0, 0, p)).sort()).toEqual(["0,0", "0,3", "3,0", "3,3"]);
    expect(points((p) => plotMirrored(4, 4, false, false, 1, 1, p))).toEqual(["1,1"]);
  });
});

describe("flood fill (R6.2, design property)", () => {
  function reference(rows: readonly string[], x: number, y: number, value: string): string[] {
    const h = rows.length;
    const w = rows[0]!.length;
    const grid = rows.map((r) => r.split(""));
    const target = grid[y]![x]!;
    if (target === value) return rows.slice();
    const queue: [number, number][] = [[x, y]];
    grid[y]![x] = value;
    while (queue.length > 0) {
      const [cx, cy] = queue.shift()!;
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || grid[ny]![nx] !== target) continue;
        grid[ny]![nx] = value;
        queue.push([nx, ny]);
      }
    }
    return grid.map((r) => r.join(""));
  }

  it("property: equals a reference BFS on random grids, and reports exactly the pixels it changed", () => {
    const cell = fc.constantFrom(".", "k", "w", "r");
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 14 }), fc.integer({ min: 1, max: 14 }), fc.infiniteStream(cell), fc.nat(), fc.nat(), fc.constantFrom(".", "k", "w", "r", "g"), (w, h, stream, sx, sy, value) => {
        const it = stream[Symbol.iterator]();
        const rows = Array.from({ length: h }, () => Array.from({ length: w }, () => it.next().value as string).join(""));
        const x = sx % w;
        const y = sy % h;
        const grid = gridFrom(rows);
        const seen = new Set<string>();
        const n = floodFill(grid.data, grid.w, grid.h, x, y, code(value), (x0, x1, yy, before) => {
          expect(before).toBe(code(rows[y]![x]!));
          for (let i = x0; i <= x1; i++) {
            expect(seen.has(`${i},${yy}`)).toBe(false);
            seen.add(`${i},${yy}`);
          }
        });
        const want = reference(rows, x, y, value);
        expect(rowsOf(grid)).toEqual(want);
        expect(n).toBe(seen.size);
        const changed = rows.reduce((a, r, yy) => a + [...r].filter((c, xx) => c !== want[yy]![xx]).length, 0);
        expect(n).toBe(rows[y]![x] === value ? 0 : changed);
      }),
      { numRuns: 300 },
    );
  });

  it("does nothing outside the sprite or when the pixel already has the color", () => {
    const g = gridFrom(["kk", "kk"]);
    expect(floodFill(g.data, g.w, g.h, -1, 0, code("w"), () => undefined)).toBe(0);
    expect(floodFill(g.data, g.w, g.h, 0, 2, code("w"), () => undefined)).toBe(0);
    expect(floodFill(g.data, g.w, g.h, 0, 0, code("k"), () => undefined)).toBe(0);
    expect(rowsOf(g)).toEqual(["kk", "kk"]);
  });

  it("fills a snake region that needs many seeds", () => {
    const rows = ["k.k.k", "k.k.k", "k.k.k", "k...k", "kkkkk"];
    const g = gridFrom(rows);
    floodFill(g.data, g.w, g.h, 1, 0, code("w"), () => undefined);
    expect(rowsOf(g)).toEqual(["kwkwk", "kwkwk", "kwkwk", "kwwwk", "kkkkk"]);
  });
});

describe("Stroke (R2.6, R6.1)", () => {
  it("records first values once, reports the net change, and reverts", () => {
    const s = strokeOn(["....", "...."]);
    expect(s.set(1, 0, code("k"))).toBe(true);
    expect(s.set(1, 0, code("w"))).toBe(true);
    expect(s.set(1, 0, code("w"))).toBe(false);
    s.set(2, 1, code("k"));
    s.set(2, 1, code("."));
    expect(s.touched).toBe(2);
    // The pixel painted and put back is not a change: one stroke, one sparse list.
    expect(s.net()).toEqual([{ x: 1, y: 0, ch: "w" }]);
    expect(s.original(1, 0)).toBe(code("."));
    s.reset();
    expect(rowsOf(s.grid)).toEqual(["....", "...."]);
    expect(s.touched).toBe(0);
    expect(s.net()).toEqual([]);
  });

  it("ignores pixels outside the sprite", () => {
    const s = strokeOn(["..", ".."]);
    expect(s.set(-1, 0, code("k"))).toBe(false);
    expect(s.set(0, 2, code("k"))).toBe(false);
    expect(s.get(5, 5)).toBe(-1);
    expect(s.dirty).toBeNull();
  });

  it("flushes the dirty rectangle once, as atlas indices, and starts a new one", () => {
    const s = strokeOn(blank(6, 6));
    const patches: { x: number; y: number; w: number; h: number; data: number[] }[] = [];
    const sink = { patch: (x: number, y: number, w: number, h: number, d: Uint8Array) => void patches.push({ x, y, w, h, data: [...d.subarray(0, w * h)] }) };
    expect(s.flush(sink)).toBe(false);
    s.set(1, 1, code("k"));
    s.set(3, 2, code("w"));
    s.set(2, 4, code("r"));
    expect(s.dirty).toEqual({ x: 1, y: 1, w: 3, h: 4 });
    expect(s.flush(sink)).toBe(true);
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({ x: 1, y: 1, w: 3, h: 4 });
    expect(patches[0]!.data).toEqual([1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 3, 0]);
    expect(s.dirty).toBeNull();
    expect(s.flush(sink)).toBe(false);
    // A reset re-marks what it reverted, so the screen is repainted.
    s.reset();
    expect(s.flush(sink)).toBe(true);
    expect(patches[1]!.data.every((v) => v === 0)).toBe(true);
  });

  it("property: net() applied to the original grid gives the stroke's grid, for any sequence of sets and resets", () => {
    const op = fc.oneof(
      fc.record({ k: fc.constant("set" as const), x: fc.integer({ min: -1, max: 8 }), y: fc.integer({ min: -1, max: 8 }), c: fc.constantFrom(".", "k", "w", "r") }),
      fc.record({ k: fc.constant("reset" as const) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 60 }), (ops) => {
        const start = blank(8, 8).map((r, y) => r.replace(/./g, (_, i) => ".kwr"[(i + y) % 4]!));
        const s = strokeOn(start);
        for (const o of ops) {
          if (o.k === "set") s.set(o.x, o.y, code(o.c));
          else s.reset();
        }
        const rows = start.map((r) => r.split(""));
        for (const c of s.net()) rows[c.y]![c.x] = c.ch;
        expect(rows.map((r) => r.join(""))).toEqual(rowsOf(s.grid));
      }),
    );
  });
});

describe("Gesture: pencil, eraser, fill, picker, line, rect (R1.1, R1.2)", () => {
  it("pencil draws a gap-free line between samples", () => {
    const s = strokeOn(blank(8, 4));
    const g = new Gesture(s, identity, cfg());
    expect(g.down({ x: 0, y: 0 })).toBe(true);
    g.move({ x: 7, y: 3 });
    g.up();
    expect(s.net()).toHaveLength(8);
    expect(g.last).toEqual({ x: 7, y: 3 });
    expect(rowsOf(s.grid)).toEqual(["kk......", "..kk....", "....kk..", "......kk"]);
  });

  it("the eraser, and right-click with any tool, paint the transparent char", () => {
    const s = strokeOn(["kkkk"]);
    const eraser = new Gesture(s, identity, cfg({ tool: "eraser" }));
    eraser.down({ x: 1, y: 0 });
    eraser.up();
    expect(rowsOf(s.grid)).toEqual(["k.kk"]);
    const right = new Gesture(s, identity, cfg({ tool: "fill", erase: true }));
    right.down({ x: 0, y: 0 });
    expect(rowsOf(s.grid)).toEqual(["..kk"]);
  });

  it("erasing in a palette without a transparent char is refused, with a reason", () => {
    const s = strokeOn(["kk"]);
    const g = new Gesture(s, identity, cfg({ tool: "eraser", transparent: null }));
    expect(g.blocked).toMatch(/transparent/);
    expect(g.down({ x: 0, y: 0 })).toBe(false);
    expect(s.touched).toBe(0);
    // Picking still works.
    expect(new Gesture(s, identity, cfg({ tool: "picker", transparent: null })).blocked).toBeNull();
  });

  it("Shift+click draws a line from the last pixel", () => {
    const s = strokeOn(blank(8, 2));
    const g = new Gesture(s, identity, cfg({ shift: true, last: { x: 1, y: 0 } }));
    g.down({ x: 6, y: 0 });
    expect(rowsOf(s.grid)[0]).toBe(".kkkkkk.");
    expect(g.last).toEqual({ x: 6, y: 0 });
    // Without a last pixel, Shift+click is just a click.
    const t = strokeOn(blank(8, 2));
    new Gesture(t, identity, cfg({ shift: true })).down({ x: 3, y: 1 });
    expect(rowsOf(t.grid)[1]).toBe("...k....");
  });

  it("line and rect rubber-band from the anchor and leave nothing of earlier samples", () => {
    const s = strokeOn(blank(6, 6));
    const g = new Gesture(s, identity, cfg({ tool: "line" }));
    g.down({ x: 0, y: 0 });
    g.move({ x: 5, y: 5 });
    g.move({ x: 5, y: 0 });
    g.up();
    expect(rowsOf(s.grid)[0]).toBe("kkkkkk");
    expect(rowsOf(s.grid)[3]).toBe("......");
    const r = strokeOn(blank(6, 6));
    const gr = new Gesture(r, identity, cfg({ tool: "rect", rectFilled: true }));
    gr.down({ x: 1, y: 1 });
    gr.move({ x: 4, y: 4 });
    gr.move({ x: 2, y: 2 });
    expect(r.net()).toHaveLength(4);
    const ro = strokeOn(blank(6, 6));
    const go = new Gesture(ro, identity, cfg({ tool: "rect" }));
    go.down({ x: 1, y: 1 });
    go.move({ x: 4, y: 4 });
    expect(rowsOf(ro.grid)).toEqual(["......", ".kkkk.", ".k..k.", ".k..k.", ".kkkk.", "......"]);
  });

  it("mirror X and Y reflect every pixel across the sprite's middle", () => {
    const s = strokeOn(blank(6, 4));
    const g = new Gesture(s, identity, cfg({ mirrorX: true, mirrorY: true }));
    g.down({ x: 0, y: 0 });
    g.move({ x: 1, y: 1 });
    expect(rowsOf(s.grid)).toEqual(["k....k", ".k..k.", ".k..k.", "k....k"]);
  });

  it("fill with a mirror fills both sides; the picker reports the char under the pointer", () => {
    const s = strokeOn(["..k..", "..k.."]);
    new Gesture(s, identity, cfg({ tool: "fill", color: code("w"), mirrorX: true })).down({ x: 0, y: 0 });
    expect(rowsOf(s.grid)).toEqual(["wwkww", "wwkww"]);
    let picked = -1;
    const p = new Gesture(s, identity, cfg({ tool: "picker", onPick: (c) => (picked = c) }));
    p.down({ x: 2, y: 1 });
    expect(picked).toBe(code("k"));
    p.move({ x: 0, y: 1 });
    expect(picked).toBe(code("w"));
    expect(s.touched).toBe(8);
  });

  it("off the sprite nothing is painted, and a pencil that leaves and re-enters continues", () => {
    const s = strokeOn(blank(4, 1));
    const g = new Gesture(s, bounded(4, 1), cfg());
    expect(g.down({ x: -2, y: 0 })).toBe(false);
    expect(g.down({ x: 0, y: 0 })).toBe(true);
    g.move({ x: 6, y: 0 });
    expect(rowsOf(s.grid)).toEqual(["kkkk"]);
  });

  it("property: a stroke's pixels are exactly the Bresenham pixels of its samples, and one undo list covers them", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ x: fc.integer({ min: 0, max: 15 }), y: fc.integer({ min: 0, max: 15 }) }), { minLength: 1, maxLength: 12 }), (path) => {
        const s = strokeOn(blank(16, 16));
        const g = new Gesture(s, identity, cfg());
        g.down(path[0]!);
        for (const p of path.slice(1)) g.move(p);
        const want = new Set<string>();
        let prev: Pt = path[0]!;
        want.add(`${prev.x},${prev.y}`);
        for (const p of path.slice(1)) {
          line(prev.x, prev.y, p.x, p.y, (x, y) => want.add(`${x},${y}`));
          prev = p;
        }
        expect(new Set(s.net().map((c) => `${c.x},${c.y}`))).toEqual(want);
      }),
    );
  });
});

describe("pixel selection (R1.1: select with move, copy, paste)", () => {
  const art = ["........", ".kk.....", ".kw.....", "........", "........"];

  it("a drag makes a marquee clipped to the sprite; a click clears it", () => {
    const s = strokeOn(art);
    const g = new SelectGesture(s, bounded(8, 5), null, code("."), false);
    g.down({ x: 6, y: 3 });
    g.move({ x: 20, y: -4 });
    expect(g.selection).toEqual({ x: 6, y: 0, w: 2, h: 4 });
    expect(g.up()).toEqual({ rect: { x: 6, y: 0, w: 2, h: 4 }, edited: false });
    const click = new SelectGesture(s, bounded(8, 5), { x: 1, y: 1, w: 2, h: 2 }, code("."), false);
    click.down({ x: 6, y: 3 });
    expect(click.up().rect).toBeNull();
  });

  it("dragging inside the selection moves its pixels, leaving transparent behind", () => {
    const s = strokeOn(art);
    const g = new SelectGesture(s, bounded(8, 5), { x: 1, y: 1, w: 2, h: 2 }, code("."), false);
    g.down({ x: 1, y: 1 });
    expect(g.moving).toBe(true);
    g.move({ x: 4, y: 2 });
    g.move({ x: 5, y: 2 });
    const r = g.up();
    expect(r).toEqual({ rect: { x: 5, y: 2, w: 2, h: 2 }, edited: true });
    expect(rowsOf(s.grid)).toEqual(["........", "........", ".....kk.", ".....kw.", "........"]);
  });

  it("Alt-drag copies, and transparent pixels of the block do not overwrite what is under it", () => {
    const s = strokeOn(["kk..", "k...", "..ww", "...w"]);
    const g = new SelectGesture(s, bounded(4, 4), { x: 0, y: 0, w: 3, h: 2 }, code("."), true);
    g.down({ x: 0, y: 0 });
    g.move({ x: 1, y: 2 });
    g.up();
    expect(rowsOf(s.grid)).toEqual(["kk..", "k...", ".kkw", ".k.w"]);
  });

  it("a move that goes off the sprite cuts the block off; cancel puts everything back", () => {
    const s = strokeOn(art);
    const g = new SelectGesture(s, bounded(8, 5), { x: 1, y: 1, w: 2, h: 2 }, code("."), false);
    g.down({ x: 1, y: 1 });
    g.move({ x: 7, y: 1 });
    expect(rowsOf(s.grid)[1]).toBe(".......k");
    g.cancel();
    expect(rowsOf(s.grid)).toEqual(art);
    expect(g.selection).toEqual({ x: 1, y: 1, w: 2, h: 2 });
  });

  it("copy, clear and stamp are the building blocks of copy, cut, paste and delete", () => {
    const s = strokeOn(art);
    const clip = copyPixels(s.grid, { x: 1, y: 1, w: 2, h: 2 });
    expect([clip.w, clip.h, [...clip.data].map((c) => String.fromCharCode(c)).join("")]).toEqual([2, 2, "kkkw"]);
    clearPixels(s, { x: 1, y: 1, w: 2, h: 2 }, code("."));
    expect(rowsOf(s.grid)).toEqual(blank(8, 5));
    expect(stampPixels(s, clip, 6, 4, code("."))).toEqual({ x: 6, y: 4, w: 2, h: 1 });
    expect(rowsOf(s.grid)[4]).toBe("......kk");
    expect(rectBetween({ x: 9, y: 9 }, { x: 12, y: 12 }, 8, 5)).toBeNull();
    expect(inRect({ x: 1, y: 1, w: 2, h: 2 }, 2, 2)).toBe(true);
    expect(inRect({ x: 1, y: 1, w: 2, h: 2 }, 3, 2)).toBe(false);
  });
});
