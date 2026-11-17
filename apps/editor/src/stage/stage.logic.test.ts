import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyOps, type Op } from "../model/ops";
import { TEST_REGISTRY, hudFile } from "../model/test-ops";
import { findIn, findNode } from "../model/tree";
import { colliderShapes, paintOverlay, type Ctx2D, type OverlayModel } from "./overlay";
import { patchesFor } from "./patches";
import { PREVIEW_ARTBOARD, PREVIEW_ROOT, stageSource } from "./stage-file";
import { StageModel } from "./stage-model";
import { HANDLES, contains, handleAt, handlePoint, moveOps, nudge, resizable, resizeOps, resizeRect, topmostAt, unionRect, type Box, type Rect } from "./tools";
import { GRID_MIN_ZOOM, MAX_ZOOM, MIN_ZOOM, artDelta, boardCss, centerPan, clampZoom, cssToArt, cssToArtExact, fitZoom, panBy, stepZoom, wheelDirection, zoomAround, zoomLabel, type View } from "./viewport";

const ctx = { registry: TEST_REGISTRY };

describe("viewport", () => {
  it("fit follows pixel-rendering.md: max(1, floor(min(availW*dpr/w, availH*dpr/h)))", () => {
    fc.assert(
      fc.property(fc.integer({ min: 100, max: 3000 }), fc.integer({ min: 100, max: 2000 }), fc.integer({ min: 8, max: 400 }), fc.integer({ min: 8, max: 300 }), fc.constantFrom(1, 1.25, 1.5, 2, 3), (aw, ah, w, h, dpr) => {
        const z = fitZoom(aw, ah, w, h, dpr, 0);
        expect(Number.isInteger(z)).toBe(true);
        expect(z).toBe(clampZoom(Math.max(1, Math.floor(Math.min((aw * dpr) / w, (ah * dpr) / h)))));
        // With the margin the board always fits inside the stage in device pixels (when it can at all).
        const zm = fitZoom(aw, ah, w, h, dpr, 24);
        if (zm > MIN_ZOOM) {
          expect(w * zm).toBeLessThanOrEqual(aw * dpr);
          expect(h * zm).toBeLessThanOrEqual(ah * dpr);
        }
      }),
    );
    expect(fitZoom(800, 500, 96, 64, 1)).toBe(7);
    expect(fitZoom(10, 10, 96, 64, 1)).toBe(1);
    expect(fitZoom(800, 500, 0, 64, 1)).toBe(1);
  });

  it("zoom steps are whole numbers inside the limits", () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
    expect(clampZoom(2.6)).toBe(3);
    expect(clampZoom(Number.NaN)).toBe(MIN_ZOOM);
    expect(zoomLabel(6)).toBe("600%");
    expect(wheelDirection({ deltaY: -3, ctrlKey: true })).toBe(1);
    expect(wheelDirection({ deltaY: 3, ctrlKey: true })).toBe(-1);
    expect(wheelDirection({ deltaY: 3, ctrlKey: false })).toBeNull();
    expect(wheelDirection({ deltaY: 0, ctrlKey: true })).toBeNull();
  });

  it("zooming around a point keeps the artboard pixel under it (to within one zoom step) and pans in whole device pixels", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), fc.integer({ min: 1, max: 20 }), fc.integer({ min: -300, max: 300 }), fc.integer({ min: -300, max: 300 }), fc.integer({ min: 0, max: 800 }), fc.integer({ min: 0, max: 500 }), fc.constantFrom(1, 1.25, 2), (z0, z1, px, py, ax, ay, dpr) => {
        const v: View = { zoom: z0, panX: px, panY: py, dpr };
        const n = zoomAround(v, z1, ax, ay);
        expect(Number.isInteger(n.panX) && Number.isInteger(n.panY)).toBe(true);
        const before = cssToArtExact(v, ax, ay);
        const after = cssToArtExact(n, ax, ay);
        expect(Math.abs(before.x - after.x)).toBeLessThanOrEqual(0.5 / n.zoom + 1e-9);
        expect(Math.abs(before.y - after.y)).toBeLessThanOrEqual(0.5 / n.zoom + 1e-9);
      }),
    );
  });

  it("css and artboard coordinates agree: the board's top-left maps to pixel 0,0 and its CSS box matches the zoom", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12 }), fc.integer({ min: -200, max: 200 }), fc.integer({ min: -200, max: 200 }), fc.constantFrom(1, 1.5, 2), (zoom, panX, panY, dpr) => {
        const v: View = { zoom, panX, panY, dpr };
        const b = boardCss(v, 96, 64);
        expect(cssToArt(v, b.left, b.top)).toEqual({ x: 0, y: 0 });
        expect(cssToArt(v, b.left + b.width - 0.001, b.top + b.height - 0.001)).toEqual({ x: 95, y: 63 });
        expect(b.width * dpr).toBeCloseTo(96 * zoom, 6);
      }),
    );
    const c = centerPan(800, 500, 96, 64, 6, 1);
    expect(c).toEqual({ panX: 112, panY: 58 });
  });

  it("a pointer travel is a whole number of artboard pixels", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), fc.double({ min: -500, max: 500, noNaN: true }), fc.double({ min: -500, max: 500, noNaN: true }), fc.constantFrom(1, 1.25, 2), (zoom, dx, dy, dpr) => {
        const d = artDelta({ zoom, panX: 0, panY: 0, dpr }, 10, 10, 10 + dx, 10 + dy);
        expect(Number.isInteger(d.dx) && Number.isInteger(d.dy)).toBe(true);
        expect(Math.abs(d.dx * zoom - dx * dpr)).toBeLessThanOrEqual(zoom / 2 + 1e-9);
      }),
    );
    expect(panBy({ zoom: 4, panX: 3, panY: 4, dpr: 2 }, 1.2, -2.6)).toEqual({ zoom: 4, panX: 5, panY: -1, dpr: 2 });
  });

  it("the model follows Fit until the user zooms or pans, and Fit brings it back", () => {
    const m = new StageModel();
    m.setViewport(800, 500, 1);
    m.setArtboard(96, 64);
    expect(m.zoom.value).toBe(7);
    expect(m.fitted.value).toBe(true);
    m.setViewport(1600, 1000, 1);
    expect(m.zoom.value).toBe(14);
    m.zoomStep(-1);
    expect(m.zoom.value).toBe(13);
    expect(m.fitted.value).toBe(false);
    m.setViewport(800, 500, 1);
    expect(m.zoom.value).toBe(13);
    m.panByCss(500, 500);
    expect(m.panX.value).toBeLessThanOrEqual(800 - 32);
    m.fit();
    expect(m.zoom.value).toBe(7);
    expect(m.fitted.value).toBe(true);
    m.zoomTo(100);
    expect(m.zoom.value).toBe(MAX_ZOOM);
    m.setArtboard(32, 32);
    expect(m.label.value).toBe("4800%");
  });
});

describe("tools", () => {
  const boxes: Box[] = [
    { id: "floor", x: 0, y: 54, w: 96, h: 10 },
    { id: "ghost", x: 10, y: 42, w: 12, h: 12 },
    { id: "cam", x: 0, y: 0, w: 0, h: 0 },
  ];
  it("hit-tests the topmost box, and never an empty one", () => {
    expect(topmostAt(boxes, 12, 50)).toBe("ghost");
    expect(topmostAt(boxes, 12, 54)).toBe("floor");
    expect(topmostAt(boxes, 50, 60)).toBe("floor");
    expect(topmostAt(boxes, 5, 5)).toBeNull();
    expect(topmostAt(boxes, 10, 41)).toBeNull();
    expect(contains(boxes[1]!, 21, 53)).toBe(true);
    expect(contains(boxes[1]!, 22, 53)).toBe(false);
  });

  it("property: the topmost box contains the point and no later box does", () => {
    const boxArb = fc.record({ id: fc.uuid(), x: fc.integer({ min: 0, max: 80 }), y: fc.integer({ min: 0, max: 50 }), w: fc.integer({ min: 0, max: 40 }), h: fc.integer({ min: 0, max: 40 }) });
    fc.assert(
      fc.property(fc.array(boxArb, { maxLength: 12 }), fc.integer({ min: -5, max: 100 }), fc.integer({ min: -5, max: 70 }), (list, x, y) => {
        const id = topmostAt(list, x, y);
        const hits = list.map((b, i) => (b.w > 0 && b.h > 0 && contains(b, x, y) ? i : -1)).filter((i) => i >= 0);
        if (hits.length === 0) expect(id).toBeNull();
        else expect(id).toBe(list[hits[hits.length - 1]!]!.id);
      }),
    );
  });

  it("property: a resize keeps the opposite edges, never goes below the minimum, and is whole pixels", () => {
    const rect = fc.record({ x: fc.integer({ min: -20, max: 80 }), y: fc.integer({ min: -20, max: 50 }), w: fc.integer({ min: 1, max: 60 }), h: fc.integer({ min: 1, max: 60 }) });
    fc.assert(
      fc.property(rect, fc.constantFrom(...HANDLES), fc.integer({ min: -80, max: 80 }), fc.integer({ min: -80, max: 80 }), (r, h, dx, dy) => {
        const n = resizeRect(r, h, dx, dy, 1);
        expect(n.w).toBeGreaterThanOrEqual(1);
        expect(n.h).toBeGreaterThanOrEqual(1);
        if (h.includes("e")) expect(n.x).toBe(r.x);
        if (h.includes("w")) expect(n.x + n.w).toBe(r.x + r.w);
        if (h.includes("s")) expect(n.y).toBe(r.y);
        if (h.includes("n")) expect(n.y + n.h).toBe(r.y + r.h);
        if (h === "n" || h === "s") expect([n.x, n.w]).toEqual([r.x, r.w]);
        if (h === "e" || h === "w") expect([n.y, n.h]).toEqual([r.y, r.h]);
      }),
    );
    expect(resizeRect({ x: 10, y: 10, w: 20, h: 20 }, "se", 5, -30, 1)).toEqual({ x: 10, y: 10, w: 25, h: 1 });
  });

  it("finds the handle under the pointer at any zoom and only near it", () => {
    const r: Rect = { x: 10, y: 10, w: 20, h: 20 };
    for (const h of HANDLES) {
      const p = handlePoint(r, h);
      expect(handleAt(r, p.x, p.y, 6)).toBe(h);
      expect(handleAt(r, p.x + 0.5 / 6, p.y, 6)).toBe(h);
    }
    expect(handleAt(r, 20, 20, 6)).toBeNull();
    expect(handleAt(r, 10 + 3, 10, 6)).toBeNull();
    expect(unionRect([{ x: 0, y: 0, w: 4, h: 4 }, { x: 10, y: 2, w: 2, h: 20 }])).toEqual({ x: 0, y: 0, w: 12, h: 22 });
    expect(unionRect([])).toBeNull();
  });

  it("move and resize operations set local positions and sizes and undo exactly", () => {
    const f = hudFile();
    const ghost = findNode(f, { owner: "Hud", id: "ghost" })!;
    const floor = findNode(f, { owner: "Hud", id: "floor" })!;
    const moved = applyOps(f, moveOps("Hud", [ghost, floor], 3, -2), ctx)!;
    expect(findNode(moved.file, { owner: "Hud", id: "ghost" })!.props.at).toEqual({ t: "vec", x: 13, y: 40 });
    expect(findNode(moved.file, { owner: "Hud", id: "floor" })!.props.at).toEqual({ t: "vec", x: 3, y: 52 });
    expect(moveOps("Hud", [ghost], 0, 0)).toEqual([]);
    expect(applyOps(moved.file, moved.inverse, ctx)!.file).toEqual(f);
    expect(resizable(floor)).toBe(true);
    expect(resizable(ghost)).toBe(false);
    const start: Rect = { x: 0, y: 54, w: 96, h: 10 };
    const ops = resizeOps("Hud", floor, start, resizeRect(start, "nw", 4, -6));
    const r = applyOps(f, ops, ctx)!.file;
    expect(findNode(r, { owner: "Hud", id: "floor" })!.props.at).toEqual({ t: "vec", x: 4, y: 48 });
    expect(findNode(r, { owner: "Hud", id: "floor" })!.props.size).toEqual({ t: "vec", x: 92, y: 16 });
    expect(nudge("ArrowLeft", false)).toEqual({ dx: -1, dy: 0 });
    expect(nudge("ArrowDown", true)).toEqual({ dx: 0, dy: 8 });
    expect(nudge("a", false)).toBeNull();
  });
});

describe("patches", () => {
  const f = hudFile();
  const pctx = { owner: "Hud", file: f, registry: TEST_REGISTRY };

  it("a move, a resize, text and look changes become in-place patches", () => {
    const ops: Op[] = [
      { t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 11, y: 42 } },
      { t: "setProp", node: { owner: "Hud", id: "floor" }, key: "size", value: { t: "vec", x: 50, y: 4 } },
      { t: "setProp", node: { owner: "Hud", id: "hp_label" }, key: "text", value: { t: "str", v: "LIFE" } },
      { t: "setProp", node: { owner: "Hud", id: "floor" }, key: "fill", value: { t: "ident", v: "w" } },
    ];
    expect(patchesFor(ops, pctx)).toEqual([
      { k: "pos", id: "ghost", x: 11, y: 42 },
      { k: "size", id: "floor", w: 50, h: 4 },
      { k: "str", id: "hp_label", prop: "text", value: "LIFE" },
      { k: "str", id: "floor", prop: "fill", value: "w" },
    ]);
  });

  it("a field edit patches with the written value, or the default when cleared; view model defaults patch too", () => {
    const main = { owner: "Hud", id: "main", index: 2 };
    expect(patchesFor([{ t: "setField", at: main, key: "strength", value: { t: "num", v: 0.5 } }], pctx)).toEqual([{ k: "field", id: "main", type: "Scanlines", key: "strength", value: { t: "num", v: 0.5 } }]);
    const cleared = patchesFor([{ t: "setField", at: main, key: "strength", value: null }], pctx)!;
    expect(cleared[0]).toMatchObject({ k: "field", key: "strength", value: TEST_REGISTRY.get("Scanlines")!.fields.find((x) => x.key === "strength")!.default });
    const vm = f.decls.find((d) => d.kind === "viewmodel");
    if (vm === undefined || vm.kind !== "viewmodel") throw new Error("no vm");
    expect(patchesFor([{ t: "replaceVmProp", vm: "Player", index: 1, prop: { ...vm.props[1]!, default: { t: "num", v: 40 } } }], pctx)).toEqual([{ k: "vm", vm: "Player", prop: "hp", value: 40 }]);
  });

  it("structural changes, unknown fields and other owners: rebuild, or nothing", () => {
    expect(patchesFor([{ t: "removeNode", node: { owner: "Hud", id: "ghost" } }], pctx)).toBeNull();
    expect(patchesFor([{ t: "setDisabled", at: { owner: "Hud", id: "main", index: 0 }, disabled: true }], pctx)).toBeNull();
    expect(patchesFor([{ t: "setField", at: { owner: "Hud", id: "main", index: 2 }, key: "nope", value: { t: "num", v: 1 } }], pctx)).toBeNull();
    expect(patchesFor([{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: null }], pctx)).toBeNull();
    expect(patchesFor([{ t: "setProp", node: { owner: "Gem", id: "x" }, key: "at", value: { t: "vec", x: 1, y: 1 } }], pctx)).toEqual([]);
    expect(patchesFor([], pctx)).toEqual([]);
  });
});

describe("stage source", () => {
  const f = hudFile();
  it("leaves out script and physics components, and post-fx when it is off", () => {
    const withFx = stageSource(f, "Hud", TEST_REGISTRY, { fx: true })!;
    const a = withFx.file.decls.find((d) => d.kind === "artboard")!;
    const types = (id: string): string[] => (a.kind === "artboard" ? (findIn(a.nodes, id)?.components.map((c) => c.type) ?? []) : []);
    expect(types("ghost")).toEqual(["HitFlash"]);
    expect(types("floor")).toEqual([]);
    expect(types("main")).toEqual(["Camera", "CameraShake", "Scanlines", "DitherVignette", "PaletteLock", "Outline"]);
    const noFx = stageSource(f, "Hud", TEST_REGISTRY, { fx: false })!;
    const b = noFx.file.decls.find((d) => d.kind === "artboard")!;
    expect(b.kind === "artboard" && findIn(b.nodes, "main")!.components.map((c) => c.type)).toEqual(["Camera", "CameraShake"]);
    expect(withFx.artboard).toBe("Hud");
    expect(withFx.rootId).toBeNull();
    expect(stageSource({ ...f, decls: f.decls.filter((d) => d.kind !== "artboard") }, null, TEST_REGISTRY, { fx: true })).toBeNull();
    expect(stageSource(f, "Missing", TEST_REGISTRY, { fx: true })!.artboard).toBe("Hud");
  });

  it("previews a prefab on a small artboard of its own", () => {
    const s = stageSource(f, "Gem", TEST_REGISTRY, { fx: true })!;
    expect(s.artboard).toBe(PREVIEW_ARTBOARD);
    expect(s.rootId).toBe(PREVIEW_ROOT);
    const board = s.file.decls.find((d) => d.kind === "artboard")!;
    expect(board.kind === "artboard" && [board.width, board.height, board.nodes[0]!.id, board.nodes[0]!.props.sprite]).toEqual([32, 32, PREVIEW_ROOT, { t: "ident", v: "gem" }]);
    expect(s.file.decls.filter((d) => d.kind === "artboard")).toHaveLength(1);
  });
});

class Recorder implements Ctx2D {
  fillStyle: string | CanvasGradient | CanvasPattern = "#000";
  globalAlpha = 1;
  rects: { x: number; y: number; w: number; h: number; color: string; alpha: number }[] = [];
  clears: number[][] = [];
  fillRect(x: number, y: number, w: number, h: number): void {
    this.rects.push({ x, y, w, h, color: String(this.fillStyle), alpha: this.globalAlpha });
  }
  clearRect(x: number, y: number, w: number, h: number): void {
    this.clears.push([x, y, w, h]);
  }
}

describe("overlay", () => {
  const base = (over: Partial<OverlayModel> = {}): OverlayModel => ({
    view: { zoom: 6, panX: 0, panY: 0, dpr: 1 },
    w: 96,
    h: 64,
    selection: [{ x: 10, y: 42, w: 12, h: 12 }],
    handlesFor: null,
    hover: null,
    grid: true,
    colliders: [],
    phase: 0,
    ...over,
  });

  it("draws only whole device pixels, inside the canvas, at every zoom and phase", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 16 }), fc.nat(40), fc.boolean(), (zoom, phase, grid) => {
        const rec = new Recorder();
        const rect: Rect = { x: 10, y: 42, w: 12, h: 12 };
        paintOverlay(rec, base({ view: { zoom, panX: 0, panY: 0, dpr: 1 }, phase, grid, selection: [rect], handlesFor: rect, hover: { x: 0, y: 54, w: 96, h: 10 }, colliders: [{ shape: "box", x: 11, y: 43, w: 10, h: 11, sensor: false }, { shape: "box", x: 0, y: 0, w: 7, h: 5, sensor: true }] }));
        expect(rec.clears).toEqual([[0, 0, 96 * zoom, 64 * zoom]]);
        for (const r of rec.rects) {
          for (const n of [r.x, r.y, r.w, r.h]) expect(Number.isInteger(n)).toBe(true);
          expect(r.w).toBeGreaterThan(0);
          expect(r.h).toBeGreaterThan(0);
        }
      }),
    );
  });

  it("shows the grid only from zoom 6 up and only when switched on", () => {
    const lines = (m: OverlayModel): number => {
      const rec = new Recorder();
      paintOverlay(rec, { ...m, selection: [] });
      return rec.rects.filter((r) => r.alpha < 1).length;
    };
    expect(lines(base({ view: { zoom: GRID_MIN_ZOOM, panX: 0, panY: 0, dpr: 1 } }))).toBe(95 + 63);
    expect(lines(base({ view: { zoom: GRID_MIN_ZOOM - 1, panX: 0, panY: 0, dpr: 1 } }))).toBe(0);
    expect(lines(base({ grid: false }))).toBe(0);
  });

  it("marching ants move with the phase and are still at phase 0 (reduced motion)", () => {
    const at = (phase: number) => {
      const rec = new Recorder();
      paintOverlay(rec, base({ grid: false, phase }));
      return JSON.stringify(rec.rects);
    };
    expect(at(0)).toBe(at(0));
    expect(at(2)).not.toBe(at(0));
    expect(at(8)).toBe(at(0));
  });

  it("handles are drawn as eight squares, solid colliders outlined and sensors dashed", () => {
    const rec = new Recorder();
    paintOverlay(rec, base({ grid: false, selection: [], handlesFor: { x: 10, y: 10, w: 20, h: 20 } }));
    expect(rec.rects.filter((r) => r.w === 7 && r.h === 7)).toHaveLength(8);
    const solidRec = new Recorder();
    paintOverlay(solidRec, base({ grid: false, selection: [], colliders: [{ shape: "box", x: 10, y: 10, w: 10, h: 10, sensor: false }] }));
    const dashRec = new Recorder();
    paintOverlay(dashRec, base({ grid: false, selection: [], colliders: [{ shape: "box", x: 10, y: 10, w: 10, h: 10, sensor: true }] }));
    expect(dashRec.rects.length).toBeGreaterThan(solidRec.rects.length);
  });

  it("collider shapes come from the document: offsets, circle sizes, sensors, disabled ones skipped", () => {
    const f = hudFile();
    const rects: Record<string, Rect> = { ghost: { x: 10, y: 42, w: 12, h: 12 }, floor: { x: 0, y: 54, w: 96, h: 10 } };
    const shapes = colliderShapes(f, "Hud", TEST_REGISTRY, (id) => rects[id] ?? null);
    expect(shapes).toEqual([
      { shape: "box", x: 0, y: 54, w: 96, h: 10, sensor: false },
      { shape: "box", x: 11, y: 43, w: 10, h: 11, sensor: false },
    ]);
    expect(colliderShapes(f, "Nope", TEST_REGISTRY, () => null)).toEqual([]);
    expect(colliderShapes(f, "Hud", TEST_REGISTRY, () => null)).toEqual([]);
    const gem = colliderShapes(f, "Gem", TEST_REGISTRY, () => ({ x: 0, y: 0, w: 5, h: 5 }));
    expect(gem).toEqual([]);
  });
});
