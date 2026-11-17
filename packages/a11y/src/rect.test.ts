/**
 * `NodeRects` must agree with `SceneRenderer`: the rectangle it reports is where the renderer really draws the node.
 * Each case draws a scene and compares the node's rectangle with the bounding box of the quads in the draw list.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { STRIDE } from "@griddle/render";
import { NodeRects } from "./rect";
import { loadA11y, type Loaded } from "./test-support";

type Quad = { x: number; y: number; w: number; h: number; uw: number; vh: number };

function quads(t: Loaded): Quad[] {
  t.renderer.draw(t.scene);
  const d = t.renderer.list.data;
  const out: Quad[] = [];
  for (let i = 0; i < t.renderer.list.count; i++) {
    const o = i * STRIDE;
    out.push({ x: d[o]!, y: d[o + 1]!, w: d[o + 2]!, h: d[o + 3]!, uw: d[o + 6]!, vh: d[o + 7]! });
  }
  return out;
}

function bbox(qs: Quad[]): [number, number, number, number] {
  const x0 = Math.min(...qs.map((q) => q.x));
  const y0 = Math.min(...qs.map((q) => q.y));
  const x1 = Math.max(...qs.map((q) => q.x + q.w));
  const y1 = Math.max(...qs.map((q) => q.y + q.h));
  return [x0, y0, x1 - x0, y1 - y0];
}

const rectOf = (t: Loaded, id: string): number[] => {
  const out = new Int32Array(4);
  new NodeRects(t.scene, t.assets).rectOf(t.scene.find(id)!, out);
  return [...out];
};

describe("NodeRects agrees with the renderer", () => {
  it("rect, sprite and nine-slice nodes, with a camera scroll", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {
  rect g at 5,3 size 60x30 fill=k {
    rect r at 7,9 size 11x6 fill=w
    sprite s: gem at 20,30
  }
  nineslice n: bar at 40,10 size 30x14
}`);
    t.scene.camera.x = 2;
    t.scene.camera.y = 1;
    t.renderer.draw(t.scene);
    expect(rectOf(t, "r")).toEqual([5 + 7 - 2, 3 + 9 - 1, 11, 6]);
    expect(rectOf(t, "s")).toEqual([5 + 20 - 2, 3 + 30 - 1, 5, 5]);
    const all = quads(t);
    // The rect fill and the gem are drawn where the rectangles say.
    expect(all.some((q) => q.x === 10 && q.y === 11 && q.w === 11 && q.h === 6)).toBe(true);
    expect(all.some((q) => q.x === 23 && q.y === 32 && q.w === 5 && q.h === 5)).toBe(true);
    // The nine-slice pieces together cover exactly its rectangle.
    const n = all.filter((q) => q.uw <= 8 && q.x >= 38 - 0 && q.y >= 9 - 1 && q.x < 40 + 30 && q.y < 10 + 14);
    expect(bbox(n)).toEqual(rectOf(t, "n"));
  });

  it("a progress node's track is the inside of its nine-slice parent, or its own box", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {
  nineslice track: bar at 38,32 size 52x6 {
    progress inside: fill bind 1
  }
  rect holder at 3,50 size 20x4 fill=s {
    progress alone: fill bind 1
  }
}`);
    t.advance(2);
    const fills = quads(t).filter((q) => q.uw === 1 && q.vh === 2);
    const boxes = fills.map((q) => [q.x, q.y, q.w, q.h]);
    expect(boxes).toContainEqual(rectOf(t, "inside"));
    expect(boxes).toContainEqual(rectOf(t, "alone"));
    expect(rectOf(t, "inside")).toEqual([40, 34, 48, 2]);
  });

  it("text: left, center and right in a sized parent, and anchored when there is none", () => {
    for (const align of ["left", "center", "right"]) {
      const t = loadA11y(`artboard A 96x64 bg=k {
  nineslice box: bar at 10,12 size 60x20 {
    text inside at 1,2 "HELLO" align ${align}
  }
  text anchored at 48,50 "WORLD" align ${align}
}`);
      t.advance(2);
      const all = quads(t);
      const glyphs = (x0: number, y0: number, x1: number, y1: number): Quad[] => all.filter((q) => q.uw === 3 && q.vh === 5 && q.x >= x0 && q.x < x1 && q.y >= y0 && q.y < y1);
      expect(bbox(glyphs(0, 0, 96, 40)), `inside ${align}`).toEqual(rectOf(t, "inside"));
      expect(bbox(glyphs(0, 40, 96, 64)), `anchored ${align}`).toEqual(rectOf(t, "anchored"));
    }
  });

  it("text with a size and a declared font: the rectangle is the glyph quads, scaled, in any alignment", () => {
    for (const align of ["left", "center", "right"]) {
      const t = loadA11y(`font tiny 2x3 {
  --- "H"
  w.
  ww
  w.
  --- "I"
  ww
  .w
  ww
}
artboard A 96x64 bg=k {
  nineslice box: bar at 10,12 size 60x20 {
    text inside at 1,2 "HI" align ${align} size=3 font=tiny
  }
  text anchored at 48,50 "HI" align ${align} size=2
  text plain at 4,56 "HI" font=tiny
}`);
      t.advance(2);
      const all = quads(t);
      // Declared-font glyphs are 2x3 atlas pixels, mite glyphs 3x5.
      const tiny = (x0: number, y0: number, x1: number, y1: number): Quad[] => all.filter((q) => q.uw === 2 && q.vh === 3 && q.x >= x0 && q.x < x1 && q.y >= y0 && q.y < y1);
      const mite = all.filter((q) => q.uw === 3 && q.vh === 5 && q.y >= 40);
      expect(bbox(tiny(0, 0, 96, 40)), `inside ${align}`).toEqual(rectOf(t, "inside"));
      expect(bbox(mite), `anchored ${align}`).toEqual(rectOf(t, "anchored"));
      expect(bbox(tiny(0, 52, 96, 64)), "plain").toEqual(rectOf(t, "plain"));
      // size=3 of a 2x3 glyph with advance 3: 3 * (3 + 2) = 15 wide, 9 tall.
      expect(rectOf(t, "inside").slice(2)).toEqual([15, 9]);
    }
  });

  it("property: for random positions, sizes and camera scroll the rectangle of a rect node is where its fill is drawn", () => {
    fc.assert(
      fc.property(
        fc.record({ x: fc.integer({ min: -20, max: 90 }), y: fc.integer({ min: -20, max: 60 }), w: fc.integer({ min: 1, max: 40 }), h: fc.integer({ min: 1, max: 30 }), cx: fc.integer({ min: -10, max: 10 }), cy: fc.integer({ min: -10, max: 10 }) }),
        ({ x, y, w, h, cx, cy }) => {
          const t = loadA11y(`artboard A 96x64 bg=k {\n  rect r at ${x},${y} size ${w}x${h} fill=w\n}`);
          t.scene.camera.x = cx;
          t.scene.camera.y = cy;
          const [rx, ry, rw, rh] = rectOf(t, "r");
          expect([rx, ry, rw, rh]).toEqual([x - cx, y - cy, w, h]);
          expect(quads(t).some((q) => q.x === rx && q.y === ry && q.w === rw && q.h === rh)).toBe(true);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("shake moves the rectangle like it moves the picture", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  rect r at 10,10 size 4x4 fill=w\n}`);
    const out = new Int32Array(4);
    new NodeRects(t.scene, t.assets).rectOf(t.scene.find("r")!, out, 2, -1);
    expect([...out]).toEqual([12, 9, 4, 4]);
  });
});
