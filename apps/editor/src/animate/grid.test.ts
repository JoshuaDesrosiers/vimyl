import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ZERO_SPAN, type TimelineNode, type TimelineTrackNode } from "@griddle/lang";
import { KEY_SIZE, paintGrid, paintRuler, type DrawCtx, trackColor, INK, PAPER } from "./grid-draw";
import { BEAT, CELL_W, ROW_H, RULER_H, TAIL_CELLS, clampFrame, contentSize, frameAtX, scrollToCell, trackAtY, visibleCells, xOfFrame, yOfTrack, type GridView } from "./grid-layout";
import { keyId } from "./timeline-model";

function timeline(frames: number, tracks: number, keysEvery = 1): TimelineNode {
  const list: TimelineTrackNode[] = Array.from({ length: tracks }, (_, i) => ({
    kind: "track",
    node: `n${i}`,
    prop: "x",
    keys: Array.from({ length: Math.ceil(frames / keysEvery) }, (_, k) => ({ kind: "key" as const, frame: k * keysEvery, value: { t: "num" as const, v: k }, span: ZERO_SPAN })),
    span: ZERO_SPAN,
    comments: [],
  }));
  return { kind: "timeline", name: "t", frames, fps: 8, loop: false, tracks: list, span: ZERO_SPAN, comments: [], trailingComments: [] };
}

/** Records the rectangles a painter fills, with the fill style and alpha at the time. */
class Recorder implements DrawCtx {
  fillStyle: string | CanvasGradient | CanvasPattern = "#000";
  globalAlpha = 1;
  font = "";
  textBaseline: CanvasTextBaseline = "alphabetic";
  rects: { x: number; y: number; w: number; h: number; style: string; alpha: number }[] = [];
  texts: string[] = [];
  clears = 0;
  fillRect(x: number, y: number, w: number, h: number): void {
    this.rects.push({ x, y, w, h, style: String(this.fillStyle), alpha: this.globalAlpha });
  }
  clearRect(): void {
    this.clears++;
  }
  fillText(t: string): void {
    this.texts.push(t);
  }
}

const view = (over: Partial<GridView> = {}): GridView => ({ scrollX: 0, scrollY: 0, width: 600, height: 240, ...over });

describe("grid layout", () => {
  it("a cell is where the arithmetic says, and the inverse functions agree", () => {
    fc.assert(
      fc.property(fc.nat(2000), fc.nat(200), fc.nat(5000), fc.nat(3000), (frame, track, sx, sy) => {
        const v = view({ scrollX: sx, scrollY: sy });
        expect(frameAtX(v, xOfFrame(v, frame) + CELL_W / 2)).toBe(frame);
        expect(frameAtX(v, xOfFrame(v, frame))).toBe(frame);
        expect(frameAtX(v, xOfFrame(v, frame) + CELL_W - 1)).toBe(frame);
        expect(trackAtY(v, yOfTrack(v, track) + ROW_H / 2, track + 1)).toBe(track);
        expect(trackAtY(v, yOfTrack(v, track) + ROW_H / 2, track)).toBe(-1);
      }),
    );
  });

  it("the visible cells are exactly those that overlap the viewport, however large the timeline", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5000 }), fc.integer({ min: 0, max: 400 }), fc.nat(60000), fc.nat(9000), fc.integer({ min: 40, max: 1200 }), fc.integer({ min: 24, max: 800 }), (frames, tracks, sx, sy, w, h) => {
        const v = view({ scrollX: sx, scrollY: sy, width: w, height: h });
        const c = visibleCells(v, frames, tracks);
        for (let f = Math.max(0, c.frame0 - 1); f <= Math.min(frames + TAIL_CELLS - 1, c.frame1 + 1); f++) {
          const overlaps = f * CELL_W < sx + w && f * CELL_W + CELL_W > sx;
          expect(f >= c.frame0 && f <= c.frame1).toBe(overlaps);
        }
        for (let t = Math.max(0, c.track0 - 1); t <= Math.min(tracks - 1, c.track1 + 1); t++) {
          const overlaps = t * ROW_H < sy + h && t * ROW_H + ROW_H > sy;
          expect(t >= c.track0 && t <= c.track1).toBe(overlaps);
        }
        // Virtualization: never more cells than the viewport can show.
        expect(c.frame1 - c.frame0 + 1).toBeLessThanOrEqual(Math.ceil(w / CELL_W) + 1);
        expect(Math.max(0, c.track1 - c.track0 + 1)).toBeLessThanOrEqual(Math.ceil(h / ROW_H) + 1);
      }),
    );
  });

  it("content size and the tail of out-of-range frames", () => {
    expect(contentSize(100, 10)).toEqual({ width: (100 + TAIL_CELLS) * CELL_W, height: 10 * ROW_H });
    expect(visibleCells(view({ scrollX: 100000 }), 10, 3).frame1).toBe(10 + TAIL_CELLS - 1);
    expect(visibleCells(view(), 10, 0)).toMatchObject({ track0: 0, track1: -1 });
  });

  it("scrollToCell moves the least that brings the cell into view and never scrolls below zero", () => {
    fc.assert(
      fc.property(fc.nat(400), fc.nat(60), fc.nat(6000), fc.nat(1500), (frame, track, sx, sy) => {
        const v = view({ scrollX: sx, scrollY: sy });
        const to = scrollToCell(v, frame, track);
        expect(to.scrollX).toBeGreaterThanOrEqual(0);
        expect(to.scrollY).toBeGreaterThanOrEqual(0);
        const inside = frame * CELL_W >= sx && frame * CELL_W + CELL_W <= sx + v.width && track * ROW_H >= sy && track * ROW_H + ROW_H <= sy + v.height;
        if (inside) expect(to).toEqual({ scrollX: sx, scrollY: sy });
        else {
          const w = { ...v, ...to };
          expect(frame * CELL_W >= w.scrollX && frame * CELL_W + CELL_W <= w.scrollX + w.width).toBe(true);
          expect(track * ROW_H >= w.scrollY && track * ROW_H + ROW_H <= w.scrollY + w.height).toBe(true);
        }
      }),
    );
  });

  it("clampFrame keeps whole frames inside the timeline", () => {
    fc.assert(fc.property(fc.double({ min: -1e6, max: 1e6, noNaN: true }), fc.integer({ min: 1, max: 999 }), (f, n) => {
      const c = clampFrame(f, n);
      expect(Number.isInteger(c) && c >= 0 && c < n).toBe(true);
    }));
  });
});

describe("paintGrid", () => {
  it("fills only whole device pixels, at any pixel ratio", () => {
    for (const dpr of [1, 1.25, 1.5, 2, 3]) {
      const rec = new Recorder();
      paintGrid(rec, dpr, view({ scrollX: 37, scrollY: 11 }), { timeline: timeline(40, 8, 3), selected: new Set([keyId(1, 3)]), drag: { refs: [{ track: 2, frame: 3 }], delta: 2, copy: false } });
      expect(rec.rects.length).toBeGreaterThan(50);
      for (const r of rec.rects) for (const n of [r.x, r.y, r.w, r.h]) expect(Number.isInteger(n), `${dpr}: ${JSON.stringify(r)}`).toBe(true);
      for (const r of rec.rects) expect(r.w > 0 && r.h > 0, JSON.stringify(r)).toBe(true);
    }
  });

  it("is black and white, with each track's keys in its property's accent (a selected key is white with a black core)", () => {
    const rec = new Recorder();
    paintGrid(rec, 1, view(), { timeline: timeline(20, 3), selected: new Set([keyId(0, 0)]), drag: null });
    const accents = new Set(timeline(20, 3).tracks.map((t) => trackColor(t.prop)));
    expect(new Set(rec.rects.map((r) => r.style))).toEqual(new Set([INK, PAPER, ...accents]));
  });

  it("draws a diamond for every visible key, and a selected key differs from an unselected one", () => {
    const tl = timeline(10, 2);
    const plain = new Recorder();
    paintGrid(plain, 1, view(), { timeline: tl, selected: new Set(), drag: null });
    const sel = new Recorder();
    paintGrid(sel, 1, view(), { timeline: tl, selected: new Set([keyId(0, 4)]), drag: null });
    // A diamond is KEY_SIZE bars (one per row); count the bars that are exactly the key's center row.
    const centerBars = (rec: Recorder) => rec.rects.filter((r) => r.style !== PAPER && r.alpha === 1 && r.w === KEY_SIZE && r.h === 1).length;
    expect(centerBars(plain)).toBe(20);
    expect(sel.rects.length).toBeGreaterThan(plain.rects.length);
    expect(sel.rects.some((r) => r.style === PAPER && r.w < KEY_SIZE && r.alpha === 1)).toBe(true);
  });

  it("paints only what is visible: a huge timeline scrolled far costs as little as a small one", () => {
    const big = timeline(2000, 120, 2);
    const small = timeline(40, 8, 2);
    const a = new Recorder();
    paintGrid(a, 1, view({ scrollX: 14 * 1000, scrollY: 24 * 60 }), { timeline: big, selected: new Set(), drag: null });
    const b = new Recorder();
    paintGrid(b, 1, view(), { timeline: small, selected: new Set(), drag: null });
    expect(a.rects.length).toBeLessThan(b.rects.length * 2);
    // Nothing is drawn outside the canvas.
    for (const r of a.rects) expect(r.x + r.w > 0 && r.y + r.h > 0 && r.x < 600 + 1 && r.y < 240 + 1).toBe(true);
  });

  it("dithers frames past the end of the timeline and not before it", () => {
    const rec = new Recorder();
    const tl = timeline(10, 1);
    paintGrid(rec, 1, view(), { timeline: tl, selected: new Set(), drag: null });
    const dots = rec.rects.filter((r) => r.alpha === 0.55 && r.w === 1 && r.h === 1);
    expect(dots.length).toBeGreaterThan(100);
    for (const d of dots) expect(d.x).toBeGreaterThanOrEqual(10 * CELL_W);
    // One lit pixel in every 4x4 block.
    expect(new Set(dots.map((d) => (d.x - 10 * CELL_W) % 4)).size).toBe(1);
  });

  it("hold spans run from a key to the next key, and from the last key to the end", () => {
    const rec = new Recorder();
    paintGrid(rec, 1, view(), { timeline: timeline(12, 1, 4), selected: new Set(), drag: null });
    const spans = rec.rects.filter((r) => r.alpha === 0.7 && r.h === 1).map((r) => [r.x, r.x + r.w]);
    const c = CELL_W / 2;
    expect(spans).toEqual([[c, 4 * CELL_W + c], [4 * CELL_W + c, 8 * CELL_W + c], [8 * CELL_W + c, 12 * CELL_W]]);
  });

  it("a drag draws hollow diamonds at the landing frames and nothing for a zero move", () => {
    const tl = timeline(20, 1, 5);
    const none = new Recorder();
    paintGrid(none, 1, view(), { timeline: tl, selected: new Set(), drag: { refs: [{ track: 0, frame: 5 }], delta: 0, copy: false } });
    const moved = new Recorder();
    paintGrid(moved, 1, view(), { timeline: tl, selected: new Set(), drag: { refs: [{ track: 0, frame: 5 }], delta: 2, copy: false } });
    expect(moved.rects.length).toBeGreaterThan(none.rects.length);
    const outside = new Recorder();
    paintGrid(outside, 1, view(), { timeline: tl, selected: new Set(), drag: { refs: [{ track: 0, frame: 15 }], delta: 20, copy: false } });
    expect(outside.rects.length).toBe(none.rects.length);
  });
});

describe("paintRuler", () => {
  it("numbers every beat, marks the end of the timeline, and fills whole device pixels", () => {
    for (const dpr of [1, 1.5, 2]) {
      const rec = new Recorder();
      paintRuler(rec, dpr, view({ scrollX: 20 }), { frames: 16, loop: true });
      expect(rec.texts).toEqual(["4", "8", "12"].map((s) => s));
      for (const r of rec.rects) for (const n of [r.x, r.y, r.w, r.h]) expect(Number.isInteger(n)).toBe(true);
    }
    const rec = new Recorder();
    paintRuler(rec, 1, view(), { frames: 16, loop: true });
    expect(rec.texts).toEqual(["0", "4", "8", "12"]);
    // The end marker is doubled for a looping timeline.
    const end = rec.rects.filter((r) => r.x === 16 * CELL_W && r.h === RULER_H);
    expect(end.map((r) => r.w)).toEqual([2]);
    const once = new Recorder();
    paintRuler(once, 1, view(), { frames: 16, loop: false });
    expect(once.rects.filter((r) => r.x === 16 * CELL_W && r.h === RULER_H).map((r) => r.w)).toEqual([1]);
    expect(BEAT).toBe(4);
  });
});
