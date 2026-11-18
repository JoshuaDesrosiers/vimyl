import { describe, expect, it, vi } from "vitest";
import { tryMount } from "@griddle/runtime";
import { TestContainer, testPage } from "../../../../packages/runtime/src/test-support";
import { hudEditor } from "../test-editor";
import { StageController, type ControllerDeps, type StagePointer } from "./stage-controller";

/** A stage whose painting code has not loaded yet (a tool is chosen, then the pointer goes down in the same tick). */
async function setup() {
  const h = hudEditor();
  h.editor.stagePaint.value = true; // the stage painting engine (off in the UI)
  const t = testPage({ webgl2: false });
  const deps: ControllerDeps = {
    createSurface: () => new TestContainer(t.doc, 480, 320) as unknown as HTMLElement,
    attach: () => undefined,
    detach: () => undefined,
    mount: vi.fn(tryMount),
    mountOptions: { ...t.options(), a11y: false },
    schedule: (fn) => queueMicrotask(fn),
  };
  const stage = new StageController(h.editor, deps);
  const stop = stage.start();
  stage.model.setViewport(800, 500, 1);
  await stage.idle();
  const at = (x: number, y: number): StagePointer => {
    const v = stage.model.view.value;
    return { x: (v.panX + x * v.zoom + v.zoom / 2) / v.dpr, y: (v.panY + y * v.zoom + v.zoom / 2) / v.dpr, button: 0, shift: false, ctrl: false };
  };
  return { ...h, stage, stop, at, doc: h.project.activeDoc.value! };
}

describe("a paint press while the painting code is loading (no lost input)", () => {
  it("is replayed once the code is loaded: the press, the pixels crossed and the release make one stroke", async () => {
    const s = await setup();
    s.editor.paint.color.value = "r";
    const before = s.doc.text();
    s.editor.setTool("pencil");
    // The code is still loading: the controller has no paint controller yet.
    expect(s.stage.paint).toBeNull();
    s.stage.pointerDown(s.at(12, 44));
    expect(s.stage.dragging).toBe(true);
    s.stage.pointerMove(s.at(13, 44));
    s.stage.pointerMove(s.at(14, 44));
    s.stage.pointerUp();
    expect(s.stage.dragging).toBe(false);
    expect(s.doc.text()).toBe(before);
    await s.stage.loadPaint();
    await s.stage.idle();
    expect(s.stage.paint).not.toBeNull();
    expect(s.stage.paint!.running).toBe(false);
    expect(s.doc.text()).not.toBe(before);
    // One stroke is one command: a single undo restores the file.
    s.doc.history.undo();
    expect(s.doc.text()).toBe(before);
    s.stop();
  });

  it("keeps painting when the button is still down after the code loads, then ends on release", async () => {
    const s = await setup();
    s.editor.paint.color.value = "r";
    s.editor.setTool("pencil");
    s.stage.pointerDown(s.at(12, 44));
    await s.stage.loadPaint();
    await Promise.resolve();
    expect(s.stage.paint!.running).toBe(true);
    s.stage.pointerMove(s.at(13, 44));
    s.stage.pointerUp();
    expect(s.stage.paint!.running).toBe(false);
    s.stop();
  });

  it("drops the press when the tool changed back to select before the code loaded", async () => {
    const s = await setup();
    const before = s.doc.text();
    s.editor.setTool("pencil");
    s.stage.pointerDown(s.at(12, 44));
    s.stage.pointerUp();
    s.editor.tool.value = "select";
    await s.stage.loadPaint();
    await s.stage.idle();
    expect(s.doc.text()).toBe(before);
    s.stop();
  });
});
