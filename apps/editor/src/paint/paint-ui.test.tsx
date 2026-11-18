// @vitest-environment happy-dom
import { act } from "react";
import axe from "axe-core";
import { beforeAll, describe, expect, it } from "vitest";
import { tryMount } from "@griddle/runtime";
import { testPage } from "../../../../packages/runtime/src/test-support";
import { Center } from "../center/Center";
import { StageModel } from "../stage/stage-model";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, key, settle, type } from "../test-utils";
import { findNode } from "../model/tree";
import { paletteDecl } from "./palette-model";
import { spriteNamed } from "./pixels";

/** A 2D context for the overlay canvas, and a recording one for the source editor's canvas (happy-dom has none). */
function stubCanvas(): { fills: string[]; restore(): void } {
  const fills: string[] = [];
  const ctx = {
    fillStyle: "",
    globalAlpha: 1,
    fillRect: (...a: number[]) => void fills.push(`${ctx.fillStyle} ${a.join(",")}`),
    clearRect: () => undefined,
  };
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  return { fills, restore: () => void (HTMLCanvasElement.prototype.getContext = orig) };
}

// The drawing tab is a lazy chunk in the app; load it once so the tests below do not wait on the module loader.
beforeAll(async () => {
  await import("../paint/DrawView");
});

/** The center column on the example project, with the runtime mounted on a fake page (Canvas2D, so the pixels are real). */
async function setup() {
  const h = hudEditor();
  const t = testPage({ webgl2: false });
  const canvas = stubCanvas();
  const r = renderIn(h.editor, <Center stageDeps={{ mount: tryMount, mountOptions: { ...t.options(), a11y: false } }} />);
  flush(() => {
    h.editor.stage.value!.model.setViewport(800, 500, 1);
    h.editor.stage.value!.model.fx.value = false;
  });
  await settle();
  await h.editor.stage.value!.idle();
  await settle();
  const doc = h.project.activeDoc.value!;
  const rows = (name: string, frame = 0): string[] => spriteNamed(doc.file.value, name)!.frames[frame]!.rows.slice();
  const stop = async () => {
    await settle();
    r.unmount();
    canvas.restore();
  };
  return { ...h, t, r, doc, rows, canvas, stop };
}

/** Opens a sprite in a drawing tab (the ghost by default; "select" goes back to the artboard), and lets the lazy view mount. */
async function pick(s: Awaited<ReturnType<typeof setup>>, tool: "select" | "pencil", sprite = "ghost"): Promise<void> {
  if (tool === "select") flush(() => s.editor.setMode("design"));
  else flush(() => s.editor.openTab({ kind: "sprite", doc: s.doc.path, name: sprite }));
  await settle();
  await s.editor.stage.value!.loadPaint();
  await settle();
}

function pointer(el: Element, type: "pointerdown" | "pointermove" | "pointerup", x: number, y: number, init: MouseEventInit = {}): void {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: type === "pointerup" ? 0 : 1, ...init });
  act(() => {
    el.dispatchEvent(e);
  });
}

/** Opens the sprite a node draws in the drawing tab (what painting a node means now). */
const select = (s: Awaited<ReturnType<typeof setup>>, id: string) => {
  const n = findNode(s.doc.file.value, { owner: "Hud", id })!;
  const sprite = n.props.sprite?.t === "ident" ? n.props.sprite.v : id;
  flush(() => s.editor.openTab({ kind: "sprite", doc: s.doc.path, name: sprite }));
};
const q = <T extends Element>(s: Awaited<ReturnType<typeof setup>>, sel: string): T | null => s.r.container.querySelector<T>(sel);

describe("the drawing tab (owner: sprites open in tabs, not on the stage)", () => {
  it("paint tools are disabled on an artboard tab and work in a sprite's tab, which shows the palette, the pixel editor and the frames", async () => {
    const s = await setup();
    flush(() => s.editor.setTool("pencil"));
    expect(s.editor.tool.value).toBe("select");
    expect(q(s, ".draw-view")).toBeNull();
    await pick(s, "pencil");
    expect(s.editor.view.value).toBe("draw");
    expect(s.editor.tool.value).toBe("pencil");
    expect(q(s, '[aria-label="Palette sweetie"]')).not.toBeNull();
    expect(q(s, ".asset-ed")!.textContent).toContain("ghost");
    expect(q(s, ".asset-ed")!.textContent).toContain("12x12");
    expect([...s.r.container.querySelectorAll(".film-frame")].map((b) => b.getAttribute("aria-label"))).toEqual(["Frame 1", "Frame 2"]);
    // Back to the artboard: the drawing view goes, and the tool is the select tool again.
    await pick(s, "select");
    expect(q(s, ".draw-view")).toBeNull();
    expect(s.editor.tool.value).toBe("select");
    await s.stop();
  });

  it("the filmstrip adds, duplicates, moves and deletes frames, one undo step each", async () => {
    const s = await setup();
    await pick(s, "pencil");
    const btn = (label: string) => [...s.r.container.querySelectorAll<HTMLButtonElement>(".film-actions button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label)!;
    const count = () => spriteNamed(s.doc.file.value, "ghost")!.frames.length;
    const f0 = s.rows("ghost", 0);
    click(btn("Duplicate"));
    expect(count()).toBe(3);
    expect(s.rows("ghost", 1)).toEqual(f0);
    expect(s.editor.paint.frameChoice.value).toEqual({ sprite: "ghost", frame: 1 });
    click(btn("+ Frame"));
    expect(count()).toBe(4);
    expect(s.rows("ghost", 2).every((r) => /^\.+$/.test(r))).toBe(true);
    click(btn("Move frame left"));
    expect(s.rows("ghost", 1).every((r) => /^\.+$/.test(r))).toBe(true);
    click(btn("Delete"));
    expect(count()).toBe(3);
    expect(s.doc.history.depth).toBe(4);
    s.editor.undo();
    expect(count()).toBe(4);
    await s.stop();
  });

  it("palette swatches carry their character, color and number key; clicking one chooses it; digits choose too (R4.1)", async () => {
    const s = await setup();
    await pick(s, "pencil");
    const sw = [...s.r.container.querySelectorAll<HTMLButtonElement>(".ctx-swatches button")];
    expect(sw.map((b) => b.textContent).join("")).toBe(".ksnpwgryc");
    expect(sw[0]!.getAttribute("aria-label")).toBe(". transparent, key 0");
    expect(sw[1]!.getAttribute("aria-label")).toBe("k #1a1c2c, key 1");
    expect(sw[9]!.getAttribute("aria-label")).toBe("c #73eff7, key 9");
    expect(sw[1]!.getAttribute("aria-keyshortcuts")).toBe("1");
    click(sw[7]!);
    expect(s.editor.paint.color.value).toBe("r");
    expect(sw[7]!.getAttribute("aria-pressed")).toBe("true");
    flush(() => s.editor.run("color2"));
    expect(s.editor.paint.color.value).toBe("s");
    expect(s.r.container.querySelectorAll('.ctx-swatches [aria-pressed="true"]')).toHaveLength(1);
    await s.stop();
  });

  it("the preset menu swaps the palette of the scene (a LUT swap) and keeps the chars (R4.2)", async () => {
    const s = await setup();
    await pick(s, "pencil");
    const stage = s.editor.stage.value!;
    const pixel = (x: number, y: number) => {
      const p = stage.host.player!;
      const out = new Uint32Array(p.scene.width * p.scene.height);
      p.backend.readNative(out);
      return out[y * p.scene.width + x]!;
    };
    const before = pixel(13, 45);
    type(q<HTMLSelectElement>(s, '.ctx-palette [aria-label="Palette preset"]')!, "dusk");
    expect(s.editor.preset.value).toBe("dusk");
    // The ghost's white is dusk's #f2e3d0; the file's text did not change.
    expect(pixel(13, 45)).toBe(0xffd0e3f2);
    expect(before).toBe(0xfff4f4f4);
    expect(s.doc.dirty.value).toBe(false);
    await s.stop();
  });
});

describe("the source editor (R3.1)", () => {
  it("draws the frame at integer cells and is a labelled, focusable canvas", async () => {
    const s = await setup();
    await pick(s, "pencil");
    select(s, "ghost");
    const canvas = q<HTMLCanvasElement>(s, ".asset-ed canvas")!;
    expect(canvas.getAttribute("role")).toBe("application");
    expect(canvas.getAttribute("aria-label")).toContain("Source of ghost, frame 1 of 2, 12 by 12 pixels");
    expect(canvas.tabIndex).toBe(0);
    // 192 / 12 = 16 device pixels per cell.
    expect([canvas.width, canvas.height]).toEqual([192, 192]);
    expect(s.canvas.fills.some((f) => f.startsWith("#f4f4f4 "))).toBe(true);
    await s.stop();
  });

  it("filmstrip frames choose the frame to paint, and a stroke there leaves the other frame alone (R2.3)", async () => {
    const s = await setup();
    await pick(s, "pencil");
    s.editor.paint.color.value = "r";
    select(s, "ghost");
    const chips = [...s.r.container.querySelectorAll<HTMLButtonElement>(".film-frame")];
    expect(chips.map((c) => c.getAttribute("aria-label"))).toEqual(["Frame 1", "Frame 2"]);
    expect(chips[0]!.getAttribute("aria-pressed")).toBe("true");
    click(chips[1]!);
    expect(s.editor.paint.frameChoice.value).toEqual({ sprite: "ghost", frame: 1 });
    const f0 = s.rows("ghost", 0);
    const canvas = q<HTMLCanvasElement>(s, ".asset-ed canvas")!;
    // Cell (3, 10): 16 device pixels per cell at DPR 1. Frame 2's feet differ from frame 1's.
    pointer(canvas, "pointerdown", 3 * 16 + 4, 10 * 16 + 4);
    pointer(canvas, "pointerup", 3 * 16 + 4, 10 * 16 + 4);
    expect(s.rows("ghost", 0)).toEqual(f0);
    expect(s.rows("ghost", 1)[10]).toBe("kwwr.kk.kwwk");
    await s.stop();
  });

  it("painting there is the same stroke as on the stage: one command, shown on the stage, right-click erases (R2.5, R2.6)", async () => {
    const s = await setup();
    await pick(s, "pencil");
    s.editor.paint.color.value = "r";
    select(s, "ghost");
    const canvas = q<HTMLCanvasElement>(s, ".asset-ed canvas")!;
    pointer(canvas, "pointerdown", 3 * 16 + 4, 3 * 16 + 4);
    pointer(canvas, "pointermove", 5 * 16 + 4, 3 * 16 + 4);
    pointer(canvas, "pointermove", 8 * 16 + 4, 3 * 16 + 4);
    pointer(canvas, "pointerup", 8 * 16 + 4, 3 * 16 + 4);
    expect(s.rows("ghost")[3]).toBe(".kwrrrrrrwk.");
    expect(s.doc.history.depth).toBe(1);
    const stage = s.editor.stage.value!;
    const p = stage.host.player!;
    const out = new Uint32Array(p.scene.width * p.scene.height);
    p.backend.readNative(out);
    expect(out[45 * p.scene.width + 13]).toBe(0xff533eb1);
    // Right button: erase with the same tool.
    pointer(canvas, "pointerdown", 4 * 16 + 4, 3 * 16 + 4, { button: 2 });
    pointer(canvas, "pointerup", 4 * 16 + 4, 3 * 16 + 4);
    expect(s.rows("ghost")[3]).toBe(".kwr.rrrrwk.");
    expect(s.doc.history.depth).toBe(2);
    await s.stop();
  });

  it("keyboard: arrow keys move a pixel cursor on the canvas, Space paints (R1.3)", async () => {
    const s = await setup();
    await pick(s, "pencil");
    s.editor.paint.color.value = "r";
    select(s, "ghost");
    const canvas = q<HTMLCanvasElement>(s, ".asset-ed canvas")!;
    flush(() => canvas.focus());
    key(canvas, "ArrowRight");
    key(canvas, "ArrowDown");
    expect(s.editor.paint.sourceCursor.value).toEqual({ x: 1, y: 1 });
    key(canvas, "ArrowDown", { shiftKey: true });
    expect(s.editor.paint.sourceCursor.value).toEqual({ x: 1, y: 9 });
    expect(key(canvas, " ").defaultPrevented).toBe(true);
    act(() => {
      canvas.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true, cancelable: true }));
    });
    expect(s.rows("ghost")[9]).toBe("krwwwwwwwwwk");
    expect(s.doc.history.depth).toBe(1);
    await s.stop();
  });
});

describe("nine-slice guides (R3.3)", () => {
  const sliceText = (s: Awaited<ReturnType<typeof setup>>) => s.doc.text().match(/nineslice panel \{[^}]*\}/)![0];

  it("each margin is a slider with a name, a range and a value", async () => {
    const s = await setup();
    await pick(s, "pencil");
    select(s, "dialog");
    const sliders = [...s.r.container.querySelectorAll<HTMLElement>('.asset-ed [role="slider"]')];
    expect(sliders.map((g) => g.getAttribute("aria-label"))).toEqual(["Top margin", "Right margin", "Bottom margin", "Left margin"]);
    const left = sliders[3]!;
    expect([left.getAttribute("aria-valuemin"), left.getAttribute("aria-valuemax"), left.getAttribute("aria-valuenow"), left.getAttribute("aria-valuetext")]).toEqual(["0", "5", "2", "2 pixels"]);
    expect(left.tabIndex).toBe(0);
    expect(q(s, ".asset-ed")!.textContent).toContain("9s 2/2/2/2 stretch");
    await s.stop();
  });

  it("arrow keys move a focused guide one pixel, Shift four, Home and End to the ends; a run of keys is one undo step", async () => {
    const s = await setup();
    await pick(s, "pencil");
    select(s, "dialog");
    const left = () => s.r.container.querySelector<HTMLElement>('.asset-ed [data-side="left"]')!;
    const before = s.doc.text();
    key(left(), "ArrowRight");
    expect(left().getAttribute("aria-valuenow")).toBe("3");
    expect(sliceText(s)).toContain("left 3");
    key(left(), "ArrowRight");
    key(left(), "ArrowLeft");
    key(left(), "ArrowRight", { shiftKey: true });
    // The middle must keep a pixel: 8 wide, right margin 2, so the most is 5.
    expect(left().getAttribute("aria-valuenow")).toBe("5");
    key(left(), "Home");
    expect(left().getAttribute("aria-valuenow")).toBe("0");
    key(left(), "End");
    expect(left().getAttribute("aria-valuenow")).toBe("5");
    // The right guide moves toward the middle with the opposite arrow.
    key(left(), "Home");
    const right = s.r.container.querySelector<HTMLElement>('.asset-ed [data-side="right"]')!;
    key(right, "ArrowLeft");
    expect(right.getAttribute("aria-valuenow")).toBe("3");
    expect(s.doc.history.depth).toBe(1);
    s.editor.undo();
    expect(s.doc.text()).toBe(before);
    await s.stop();
  });

  it("dragging a guide edits the margin in whole pixels, one command per drag", async () => {
    const s = await setup();
    await pick(s, "pencil");
    select(s, "dialog");
    const top = q<HTMLElement>(s, '.asset-ed [data-side="top"]')!;
    // 8 rows at 24 device pixels per cell (192 / 8): grid line 3 is at y 72.
    pointer(top, "pointerdown", 20, 48);
    pointer(top, "pointermove", 20, 70);
    pointer(top, "pointermove", 20, 74);
    pointer(top, "pointerup", 20, 74);
    expect(sliceText(s)).toContain("top 3");
    expect(s.doc.history.depth).toBe(1);
    expect(findNode(s.doc.file.value, { owner: "Hud", id: "dialog" })).not.toBeNull();
    await s.stop();
  });

  it("offers to add guides to a nine-slice sprite that has no rule", async () => {
    const s = await setup();
    await pick(s, "pencil");
    s.doc.run("Drop the rule", [{ t: "removeDecl", index: s.doc.file.value.decls.findIndex((d) => d.kind === "nineslice" && d.sprite === "panel") }]);
    // The stage rebuilds on an animation frame: let it come before waiting for the rebuild to finish.
    await settle();
    await s.editor.stage.value!.idle();
    select(s, "dialog");
    await settle();
    expect(s.r.container.querySelectorAll('.asset-ed [role="slider"]')).toHaveLength(0);
    const add = [...s.r.container.querySelectorAll<HTMLButtonElement>(".asset-ed button")].find((b) => b.textContent === "Add slice guides")!;
    click(add);
    expect(sliceText(s)).toContain("top 1 right 1 bottom 1 left 1");
    await s.stop();
  });
});

describe("palette editor (R4.3)", () => {
  it("adds a color, shows warnings in words, merges two characters and writes a preset, each as one command", async () => {
    const s = await setup();
    await pick(s, "pencil");
    click([...s.r.container.querySelectorAll<HTMLButtonElement>(".ctx-row button")].find((b) => b.textContent === "Edit")!);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Edit palette sweetie");
    expect(dialog.textContent).toContain("Warning: ");
    expect(dialog.textContent).toMatch(/hard to see on the background k/);

    const add = dialog.querySelector('form[aria-label="Add a color"]')!;
    type(add.querySelector("input")! as HTMLInputElement, "#ff00ff");
    act(() => {
      add.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(paletteDecl(s.doc.file.value, "sweetie")!.decl.entries.at(-1)).toMatchObject({ char: "a", color: "#ff00ff" });
    expect(s.doc.history.depth).toBe(1);

    const merge = dialog.querySelector('form[aria-label="Merge two characters"]')!;
    type(merge.querySelector('[aria-label="Merge this character"]') as HTMLSelectElement, "y");
    type(merge.querySelector('[aria-label="into this character"]') as HTMLSelectElement, "g");
    act(() => {
      merge.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(paletteDecl(s.doc.file.value, "sweetie")!.decl.entries.some((e) => e.char === "y")).toBe(false);
    expect(s.rows("fill_low")).toEqual(["g", "g"]);
    expect(s.doc.history.depth).toBe(2);
    s.editor.undo();
    expect(s.rows("fill_low")).toEqual(["y", "y"]);
    await settle();
    await s.editor.stage.value!.idle();
    expect(s.editor.stage.value!.problem.value).toBe("");
    await s.stop();
  });

  it("says why a bad color or character is refused, and has no axe violations", async () => {
    const s = await setup();
    await pick(s, "pencil");
    click([...s.r.container.querySelectorAll<HTMLButtonElement>(".ctx-row button")].find((b) => b.textContent === "Edit")!);
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const add = dialog.querySelector('form[aria-label="Add a color"]')!;
    type(add.querySelector("input")! as HTMLInputElement, "not a color");
    act(() => {
      add.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(dialog.querySelector('[role="alert"]')!.textContent).toMatch(/Error: not a color is not a color/);
    const opts = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };
    const v = (await axe.run(dialog, opts)).violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`);
    expect(v).toEqual([]);
    const dock = (await axe.run(s.r.container, opts)).violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`);
    expect(dock).toEqual([]);
    await s.stop();
  });
});

describe("StageModel reserve (R3.2)", () => {
  it("fits the artboard beside the reserved column, and pushes a moved view clear of it", () => {
    const m = new StageModel();
    m.setViewport(800, 500, 1);
    m.setArtboard(96, 64);
    m.fit();
    const free = m.panX.value;
    expect(free).toBeLessThan(100);
    m.setReserve(240);
    // Fitted view: the board is centered in the 560 px left over, at the largest whole zoom that fits.
    expect(m.panX.value).toBeGreaterThanOrEqual(240);
    expect(m.panX.value + 96 * m.zoom.value).toBeLessThanOrEqual(800);
    m.setReserve(0);
    expect(m.panX.value).toBe(free);
    // A view the user panned is pushed right only when the board still fits.
    m.zoomTo(3);
    m.setPan(10, 10);
    m.setReserve(240);
    expect(m.panX.value).toBe(240);
    m.zoomTo(8);
    m.setPan(10, 10);
    m.setReserve(250);
    expect(m.panX.value).toBe(10);
  });
});
