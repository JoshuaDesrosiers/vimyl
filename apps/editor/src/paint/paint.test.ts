import { describe, expect, it, vi } from "vitest";
import { paintTarget } from "@griddle/render";
import { tryMount } from "@griddle/runtime";
import { TestContainer, testPage } from "../../../../packages/runtime/src/test-support";
import { newNode } from "../model/ops";
import { StageController, type ControllerDeps, type StagePointer } from "../stage/stage-controller";
import { hudEditor } from "../test-editor";
import type { PaintKey } from "./keys";
import { spriteNamed } from "./pixels";

/** Packed colors of the sweetie palette entries, as the Canvas2D raster writes them (`r | g << 8 | b << 16 | a << 24`). */
const C = { k: 0xff2c1c1a, r: 0xff533eb1, g: 0xff64b738, y: 0xff75cdff, w: 0xfff4f4f4, c: 0xfff7ef73, s: 0xff573c33 } as const;

async function setup() {
  const h = hudEditor();
  h.editor.stagePaint.value = true; // the stage painting engine (off in the UI)
  // Canvas2D on the fake 2D context: a real CPU raster, so the tests read back the pixels the user would see.
  const t = testPage({ webgl2: false });
  const mount = vi.fn(tryMount);
  const frames: (() => void)[] = [];
  const manual = { on: false };
  const deps: ControllerDeps = {
    createSurface: () => new TestContainer(t.doc, 480, 320) as unknown as HTMLElement,
    attach: () => undefined,
    detach: () => undefined,
    mount,
    mountOptions: { ...t.options(), a11y: false },
    // Rebuilds run as microtasks; once `manual.on` is set the test decides when an animation frame happens.
    schedule: (fn) => (manual.on ? void frames.push(fn) : queueMicrotask(fn)),
  };
  const stage = new StageController(h.editor, deps);
  const stop = stage.start();
  stage.model.setViewport(800, 500, 1);
  // No post passes: the pixels read back are the palette colors themselves.
  stage.model.fx.value = false;
  await stage.loadPaint();
  await stage.idle();
  const at = (x: number, y: number): Pick<StagePointer, "x" | "y"> => {
    const v = stage.model.view.value;
    return { x: (v.panX + x * v.zoom + v.zoom / 2) / v.dpr, y: (v.panY + y * v.zoom + v.zoom / 2) / v.dpr };
  };
  const ptr = (x: number, y: number, extra: Partial<StagePointer> = {}): StagePointer => ({ ...at(x, y), button: 0, shift: false, ctrl: false, ...extra });
  const doc = h.project.activeDoc.value!;
  const pixel = (x: number, y: number): number => {
    const p = stage.host.player!;
    const out = new Uint32Array(p.scene.width * p.scene.height);
    p.backend.readNative(out);
    return out[y * p.scene.width + x]!;
  };
  /** Presses at the first point, drags through the rest, releases. */
  const drag = (points: [number, number][], extra: Partial<StagePointer> = {}): void => {
    stage.pointerDown(ptr(points[0]![0], points[0]![1], extra));
    for (const p of points.slice(1)) stage.pointerMove(ptr(p[0], p[1], extra));
    stage.pointerUp();
  };
  const rows = (name: string, frame = 0): string[] => spriteNamed(doc.file.value, name)!.frames[frame]!.rows.slice();
  return { ...h, t, mount, stage, stop, ptr, doc, pixel, drag, rows, frames, manual };
}

const key = (k: string, extra: Partial<PaintKey> = {}): PaintKey => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...extra });

describe("painting in place (R2)", () => {
  it("a pencil stroke edits the source sprite, shows on the stage at once, and is one undo step (R2.1, R2.5, R2.6)", async () => {
    const s = await setup();
    const before = s.doc.text();
    const spy = vi.spyOn(s.stage.host.player!.backend, "patchAtlas");
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    expect(s.pixel(13, 45)).toBe(C.w);
    // The ghost sits at 10,42: art pixels 13..18 of row 45 are sprite pixels 3..8 of row 3.
    s.drag([[13, 45], [18, 45]]);
    expect(s.rows("ghost")[3]).toBe(".kwrrrrrrwk.");
    for (let x = 13; x <= 18; x++) expect(s.pixel(x, 45)).toBe(C.r);
    expect(s.pixel(12, 45)).toBe(C.w);
    expect(spy).toHaveBeenCalled();
    expect(s.mount).toHaveBeenCalledTimes(1);
    expect(s.doc.history.depth).toBe(1);
    expect(s.project.selection.items.value).toEqual([{ kind: "node", owner: "Hud", id: "ghost" }]);

    expect(s.editor.undo());
    await s.stage.idle();
    expect(s.doc.text()).toBe(before);
    // Sprite pixel (4, 3) is one of the ghost's black eyes.
    expect(s.pixel(14, 45)).toBe(C.k);
    s.editor.redo();
    expect(s.pixel(14, 45)).toBe(C.r);
    // Undo and redo repaint the atlas: the scene is never rebuilt.
    expect(s.mount).toHaveBeenCalledTimes(1);
    s.stop();
  });

  it("every instance of the asset changes in the same redraw (R2.5)", async () => {
    const s = await setup();
    s.doc.run("Add a second ghost", [{ t: "insertNode", owner: "Hud", parent: null, index: 99, node: newNode("sprite", "ghost2", { at: { t: "vec", x: 60, y: 10 }, sprite: { t: "ident", v: "ghost" } }) }]);
    await s.stage.idle();
    expect(s.pixel(63, 13)).toBe(C.w);
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    s.drag([[13, 45]]);
    expect(s.pixel(13, 45)).toBe(C.r);
    expect(s.pixel(63, 13)).toBe(C.r);
    s.stop();
  });

  it("paints the frame chosen in the source editor, not the displayed one (R2.3)", async () => {
    const s = await setup();
    const frame0 = s.rows("ghost", 0);
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    s.editor.paint.frameChoice.value = { sprite: "ghost", frame: 1 };
    s.drag([[13, 45]]);
    expect(s.rows("ghost", 0)).toEqual(frame0);
    expect(s.rows("ghost", 1)[3]).toBe(".kwrkwwkwwk.");
    // The displayed frame is 0, so the stage did not change where it was clicked.
    expect(s.pixel(13, 45)).toBe(C.w);
    s.stop();
  });

  it("a nine-slice's stretched pixel is one source texel, so the whole band it stands for changes (R2.2)", async () => {
    const s = await setup();
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    // The dialog (panel, 62x20 at 28,6): the top edge between the corners is 4 source pixels stretched over 58.
    const surface = s.stage.host.surfaceOf("dialog")!;
    expect(surface.kind).toBe("nineslice");
    const band: number[] = [];
    const rest: number[] = [];
    for (let x = 30; x < 88; x++) (paintTarget(surface, x, 6)!.sx === 2 ? band : rest).push(x);
    expect(band.length).toBeGreaterThan(10);
    s.drag([[band[3]!, 6]]);
    expect(s.rows("panel")[0]).toBe(".krkkkk.");
    for (const x of band) expect(s.pixel(x, 6)).toBe(C.r);
    for (const x of rest) expect(s.pixel(x, 6)).toBe(C.k);
    // Corners are 1:1: the pixel at the very corner is texel (1, 0), one pixel, not a band.
    s.drag([[29, 6]]);
    expect(s.rows("panel")[0]).toBe(".rrkkkk.");
    expect(s.pixel(28, 6)).toBe(C.k);
    s.stop();
  });

  it("a progress fill paints the fill sprite it shows, and the empty part of its track falls through to the bar (R2.4)", async () => {
    const s = await setup();
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    // hp 72: the fill is 35 of 48 pixels wide at 40,34 and 2 pixels tall: a 1x2 sprite stretched.
    s.drag([[45, 34]]);
    expect(s.rows("fill")).toEqual(["r", "g"]);
    for (const x of [40, 60, 74]) {
      expect(s.pixel(x, 34)).toBe(C.r);
      expect(s.pixel(x, 35)).toBe(C.g);
    }
    // Beyond the fill, the bar's interior (a nine-slice) is what is under the pointer.
    s.drag([[80, 34]]);
    expect(s.rows("bar")[2]).toBe("kw...rwk");
    expect(s.project.selection.items.value).toEqual([{ kind: "node", owner: "Hud", id: "hp_bar" }]);
    s.stop();
  });

  it("a state machine's sprite override is what gets painted (R2.4)", async () => {
    const s = await setup();
    const vm = s.doc.file.value.decls.find((d) => d.kind === "viewmodel" && d.name === "Player");
    if (vm === undefined || vm.kind !== "viewmodel") throw new Error("no view model");
    const hp = vm.props.findIndex((p) => p.name === "hp");
    s.doc.run("Hurt", [{ t: "replaceVmProp", vm: "Player", index: hp, prop: { ...vm.props[hp]!, default: { t: "num", v: 10 } } }]);
    await s.stage.idle();
    expect(s.stage.host.player!.scene.find("hp_fill")!.sprite).toBe("fill_low");
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    // 10% of 48 is 5 pixels of fill.
    s.drag([[41, 34]]);
    expect(s.rows("fill_low")).toEqual(["r", "y"]);
    expect(s.rows("fill")).toEqual(["g", "g"]);
    s.stop();
  });

  it("paints a prefab's sprite when the prefab is being edited (R2.1)", async () => {
    const s = await setup();
    s.project.scope.value = "Gem";
    await s.stage.idle();
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    // The preview centers the gem at 13,13; its middle pixel is the white one.
    s.drag([[15, 15]]);
    expect(s.rows("gem")[2]).toBe("yyryy");
    expect(s.project.selection.items.value).toEqual([{ kind: "prefab", name: "Gem" }]);
    s.stop();
  });

  it("nothing is painted over a node that is not an asset, and a click on one says so", async () => {
    const s = await setup();
    s.editor.setTool("pencil");
    s.drag([[50, 58]]);
    expect(s.doc.history.depth).toBe(0);
    expect(s.pixel(50, 58)).toBe(C.s);
    s.stop();
  });
});

describe("tools on the stage (R1)", () => {
  it("Shift+click draws a line from the last pixel, right-click erases with any tool (R1.2)", async () => {
    const s = await setup();
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    s.drag([[11, 44]]);
    s.drag([[16, 44]], { shift: true });
    expect(s.rows("ghost")[2]).toBe(".rrrrrrwwwk.");
    s.editor.setTool("line");
    s.drag([[11, 44], [11, 44]], { button: 2 });
    expect(s.rows("ghost")[2]).toBe("..rrrrrwwwk.");
    s.stop();
  });

  it("picker takes a color without a command; fill replaces a region; rect outlines (R1.1)", async () => {
    const s = await setup();
    s.editor.setTool("picker");
    s.drag([[10, 49]]);
    expect(s.editor.paint.color.value).toBe("k");
    expect(s.doc.history.depth).toBe(0);
    s.editor.setTool("fill");
    s.editor.paint.color.value = "y";
    s.drag([[16, 50]]);
    expect(s.rows("ghost").join("")).not.toContain("w");
    expect(s.rows("ghost")[4]).toBe(".kyykyykyyk.");
    expect(s.doc.history.depth).toBe(1);
    s.editor.setTool("rect");
    s.editor.paint.color.value = "c";
    s.drag([[10, 42], [12, 44]]);
    expect(s.rows("ghost").slice(0, 3)).toEqual(["ccc.kkkk....", "c.ckyyyykk..", "cccyyyyyyyk."]);
    expect(s.doc.history.depth).toBe(2);
    s.editor.paint.rectFilled.value = true;
    s.drag([[10, 42], [12, 44]]);
    expect(s.rows("ghost").slice(0, 3)).toEqual(["ccc.kkkk....", "ccckyyyykk..", "cccyyyyyyyk."]);
    s.stop();
  });

  it("mirror X paints both sides of the sprite (R1.1)", async () => {
    const s = await setup();
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    s.editor.paint.mirrorX.value = true;
    s.drag([[10, 45]]);
    expect(s.rows("ghost")[3]).toBe("rkwwkwwkwwkr");
    expect(s.doc.history.depth).toBe(1);
    s.stop();
  });

  it("select pixels: drag a marquee, drag inside to move, one command (R1.1)", async () => {
    const s = await setup();
    s.editor.setTool("marquee");
    s.drag([[12, 43], [15, 43]]);
    expect(s.editor.paint.selection.value).toEqual({ sprite: "ghost", frame: 0, rect: { x: 2, y: 1, w: 4, h: 1 } });
    expect(s.doc.history.depth).toBe(0);
    s.drag([[12, 43], [12, 44]]);
    expect(s.rows("ghost").slice(1, 3)).toEqual(["......wwkk..", ".kkkwwwwwwk."]);
    expect(s.editor.paint.selection.value!.rect).toEqual({ x: 2, y: 2, w: 4, h: 1 });
    expect(s.doc.history.depth).toBe(1);
    expect(s.pixel(12, 44)).toBe(C.k);
    s.editor.undo();
    expect(s.rows("ghost")[1]).toBe("..kkwwwwkk..");
    s.stop();
  });

  it("copy, paste, cut and delete go through the same undo stack (R1.1)", async () => {
    const s = await setup();
    s.editor.setTool("marquee");
    s.drag([[12, 43], [15, 43]]);
    expect(s.stage.paintKeyDown(key("c", { ctrlKey: true }))).toBe(true);
    expect(s.editor.paint.clipboard).toMatchObject({ w: 4, h: 1 });
    s.editor.paint.cursor.value = { x: 12, y: 47 };
    expect(s.stage.paintKeyDown(key("v", { ctrlKey: true }))).toBe(true);
    // Pasted with its corner at the cursor: sprite pixel (2, 5). The block's own pixels, none transparent here.
    expect(s.rows("ghost")[5]).toBe("kwkkwwwwwrwk");
    expect(s.editor.paint.selection.value!.rect).toEqual({ x: 2, y: 5, w: 4, h: 1 });
    expect(s.stage.paintKeyDown(key("Delete"))).toBe(true);
    expect(s.rows("ghost")[5]).toBe("kw....wwwrwk");
    expect(s.doc.history.depth).toBe(2);
    s.stop();
  });
});

describe("keyboard painting (R1.3)", () => {
  it("arrow keys move the pixel cursor, Space paints while held, releasing ends the stroke", async () => {
    const s = await setup();
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    s.editor.paint.cursor.value = { x: 13, y: 45 };
    expect(s.stage.paintKeyDown(key("ArrowRight"))).toBe(true);
    expect(s.editor.paint.cursor.value).toEqual({ x: 14, y: 45 });
    expect(s.stage.paintKeyDown(key(" "))).toBe(true);
    expect(s.stage.paintKeyDown(key(" ", { repeat: true }))).toBe(true);
    expect(s.stage.paintKeyDown(key("ArrowRight"))).toBe(true);
    expect(s.doc.history.depth).toBe(0);
    expect(s.stage.paintKeyUp(key(" "))).toBe(true);
    expect(s.rows("ghost")[3]).toBe(".kwwrrwkwwk.");
    expect(s.doc.history.depth).toBe(1);
    // Shift moves eight pixels, and the cursor never leaves the artboard.
    expect(s.stage.paintKeyDown(key("ArrowDown", { shiftKey: true }))).toBe(true);
    expect(s.editor.paint.cursor.value).toEqual({ x: 15, y: 53 });
    for (let i = 0; i < 20; i++) s.stage.paintKeyDown(key("ArrowLeft", { shiftKey: true }));
    expect(s.editor.paint.cursor.value!.x).toBe(0);
    s.stop();
  });

  it("Escape abandons a stroke and puts the pixels back", async () => {
    const s = await setup();
    s.editor.setTool("pencil");
    s.editor.paint.color.value = "r";
    s.editor.paint.cursor.value = { x: 13, y: 45 };
    s.stage.paintKeyDown(key(" "));
    s.stage.paintKeyDown(key("ArrowRight"));
    // The pixels reach the screen on the next animation frame (a microtask in these tests).
    await Promise.resolve();
    expect(s.pixel(14, 45)).toBe(C.r);
    expect(s.stage.paintKeyDown(key("Escape"))).toBe(true);
    expect(s.pixel(14, 45)).toBe(C.k);
    expect(s.doc.history.depth).toBe(0);
    // With nothing to cancel, Escape is left to the rest of the editor (it stops the scene).
    expect(s.stage.paintKeyDown(key("Escape"))).toBe(false);
    s.stop();
  });

  it("select pixels: Space starts the marquee, arrows size it, Enter confirms; no tool, no keys", async () => {
    const s = await setup();
    expect(s.stage.paintKeyDown(key("ArrowRight"))).toBe(false);
    s.editor.setTool("marquee");
    s.editor.paint.cursor.value = { x: 12, y: 43 };
    s.stage.paintKeyDown(key(" "));
    s.stage.paintKeyUp(key(" "));
    for (let i = 0; i < 3; i++) s.stage.paintKeyDown(key("ArrowRight"));
    expect(s.editor.paint.selection.value!.rect).toEqual({ x: 2, y: 1, w: 4, h: 1 });
    expect(s.stage.paintKeyDown(key("Enter"))).toBe(true);
    expect(s.stage.paint!.running).toBe(false);
    expect(s.editor.paint.selection.value!.rect).toEqual({ x: 2, y: 1, w: 4, h: 1 });
    // Alt+arrow moves the selected pixels one pixel.
    expect(s.stage.paintKeyDown(key("ArrowDown", { altKey: true }))).toBe(true);
    expect(s.rows("ghost")[2]).toBe(".kkkwwwwwwk.");
    s.stop();
  });

  it("tool and color shortcuts: letters choose tools, digits choose palette colors", async () => {
    const s = await setup();
    s.editor.run("toolPencil");
    expect(s.editor.tool.value).toBe("pencil");
    s.editor.run("color3");
    // sweetie: k s n p w g r y c: the third opaque color is n.
    expect(s.editor.paint.color.value).toBe("n");
    s.editor.run("color0");
    expect(s.editor.paint.color.value).toBe(".");
    s.editor.run("toolSelect");
    expect(s.editor.tool.value).toBe("select");
    s.stop();
  });
});
