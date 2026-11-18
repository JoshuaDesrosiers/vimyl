import { describe, expect, it, vi } from "vitest";
import { tryMount } from "@griddle/runtime";
import { TestContainer, testPage } from "../../../../packages/runtime/src/test-support";
import { hudEditor } from "../test-editor";
import { findNode } from "../model/tree";
import { StageController, type ControllerDeps, type StagePointer } from "./stage-controller";

async function setup() {
  const h = hudEditor();
  const t = testPage();
  const mount = vi.fn(tryMount);
  const deps: ControllerDeps = {
    createSurface: () => new TestContainer(t.doc, 480, 320) as unknown as HTMLElement,
    attach: () => undefined,
    detach: () => undefined,
    mount,
    mountOptions: { ...t.options(), a11y: false },
    schedule: (fn) => queueMicrotask(fn),
  };
  const stage = new StageController(h.editor, deps);
  const stop = stage.start();
  stage.model.setViewport(800, 500, 1);
  await stage.idle();
  const at = (x: number, y: number): Pick<StagePointer, "x" | "y"> => {
    const v = stage.model.view.value;
    return { x: (v.panX + x * v.zoom + v.zoom / 2) / v.dpr, y: (v.panY + y * v.zoom + v.zoom / 2) / v.dpr };
  };
  const ptr = (x: number, y: number, extra: Partial<StagePointer> = {}): StagePointer => ({ ...at(x, y), button: 0, shift: false, ctrl: false, ...extra });
  return { ...h, t, mount, stage, stop, at, ptr, doc: h.project.activeDoc.value! };
}

describe("StageController", () => {
  it("mounts the paused artboard through the real runtime and reports it", async () => {
    const s = await setup();
    expect(s.mount).toHaveBeenCalledTimes(1);
    const p = s.stage.host.player!;
    expect(p.playing).toBe(false);
    expect(p.kind).toBe("webgl2");
    expect(p.artboard).toBe("Hud");
    expect(s.stage.model.artboard.value).toEqual({ w: 96, h: 64 });
    expect(s.stage.model.zoom.value).toBe(7);
    expect(s.editor.stats.value).toMatchObject({ backend: "webgl2", entities: 13 });
    expect(s.stage.host.rectOf("ghost")).toEqual({ x: 10, y: 42, w: 12, h: 12 });
    expect(s.stage.host.rectOf("floor")).toEqual({ x: 0, y: 54, w: 96, h: 10 });
    expect(s.stage.host.boxes().map((b) => b.id)).toContain("hp_fill");
    expect(s.stage.host.boxes().map((b) => b.id)).not.toContain("main");
    // Scripts and physics never reach the stage: no Rapier, no script diagnostics beyond the warnings.
    expect(p.scene.find("ghost")!.components.map((c) => c.constructor.name)).toEqual(["HitFlash"]);
    expect(s.stage.problem.value).toBe("");
    s.stop();
  });

  it("click selects the topmost node, shift adds, an empty spot clears", async () => {
    const s = await setup();
    const sel = () => s.project.selection.items.value.map((i) => (i.kind === "node" ? i.id : i.name));
    s.stage.pointerDown(s.ptr(16, 48));
    s.stage.pointerUp();
    expect(sel()).toEqual(["ghost"]);
    s.stage.pointerDown(s.ptr(50, 58, { shift: true }));
    s.stage.pointerUp();
    expect(sel()).toEqual(["ghost", "floor"]);
    s.stage.pointerDown(s.ptr(16, 48, { ctrl: true }));
    expect(sel()).toEqual(["floor"]);
    s.stage.pointerUp();
    s.stage.pointerDown(s.ptr(3, 30));
    s.stage.pointerUp();
    expect(sel()).toEqual([]);
    s.stage.pointerMove(s.ptr(16, 48));
    expect(s.editor.cursor.value).toEqual({ x: 16, y: 48 });
    expect(s.stage.hover.value).toEqual({ x: 10, y: 42, w: 12, h: 12 });
    s.stage.pointerMove({ ...s.ptr(0, 0), x: -50, y: -50 });
    expect(s.editor.cursor.value).toBeNull();
    s.stop();
  });

  it("dragging moves the selection in whole pixels, patched in place, as one undo step", async () => {
    const s = await setup();
    s.stage.pointerDown(s.ptr(16, 48));
    expect(s.stage.dragging).toBe(true);
    const z = s.stage.model.zoom.value;
    s.stage.pointerMove({ ...s.ptr(16, 48), x: s.at(16, 48).x + 3 * z + 2, y: s.at(16, 48).y - 2 * z });
    s.stage.pointerMove({ ...s.ptr(16, 48), x: s.at(16, 48).x + 5 * z, y: s.at(16, 48).y - 2 * z });
    s.stage.pointerUp();
    expect(findNode(s.doc.file.value, { owner: "Hud", id: "ghost" })!.props.at).toEqual({ t: "vec", x: 15, y: 40 });
    expect(s.stage.host.rectOf("ghost")).toEqual({ x: 15, y: 40, w: 12, h: 12 });
    expect(s.mount).toHaveBeenCalledTimes(1);
    expect(s.doc.history.depth).toBe(1);
    expect(s.editor.undo());
    await s.stage.idle();
    expect(s.stage.host.rectOf("ghost")).toEqual({ x: 10, y: 42, w: 12, h: 12 });
    expect(s.doc.dirty.value).toBe(false);
    s.stop();
  });

  it("a click without movement changes nothing, and a sub-pixel jiggle is not a move", async () => {
    const s = await setup();
    s.stage.pointerDown(s.ptr(16, 48));
    s.stage.pointerMove({ ...s.ptr(16, 48), x: s.at(16, 48).x + 1 });
    s.stage.pointerUp();
    expect(s.doc.dirty.value).toBe(false);
    s.stop();
  });

  it("handles resize a rect, and a resize from the west moves its position too", async () => {
    const s = await setup();
    s.stage.pointerDown(s.ptr(50, 58));
    s.stage.pointerUp();
    const z = s.stage.model.zoom.value;
    const v = s.stage.model.view.value;
    // The east handle of the floor: x = 96, y = 59.
    const east = { x: (v.panX + 96 * z) / v.dpr, y: (v.panY + 59 * z) / v.dpr };
    s.stage.pointerDown({ ...east, button: 0, shift: false, ctrl: false });
    s.stage.pointerMove({ ...east, x: east.x - 6 * z, button: 0, shift: false, ctrl: false });
    s.stage.pointerUp();
    expect(findNode(s.doc.file.value, { owner: "Hud", id: "floor" })!.props.size).toEqual({ t: "vec", x: 90, y: 10 });
    const west = { x: (v.panX + 0) / v.dpr, y: (v.panY + 59 * z) / v.dpr };
    s.stage.pointerDown({ ...west, button: 0, shift: false, ctrl: false });
    s.stage.pointerMove({ ...west, x: west.x + 4 * z, button: 0, shift: false, ctrl: false });
    s.stage.pointerUp();
    const floor = findNode(s.doc.file.value, { owner: "Hud", id: "floor" })!;
    expect([floor.props.at, floor.props.size]).toEqual([{ t: "vec", x: 4, y: 54 }, { t: "vec", x: 86, y: 10 }]);
    expect(s.stage.host.rectOf("floor")).toEqual({ x: 4, y: 54, w: 86, h: 10 });
    expect(s.mount).toHaveBeenCalledTimes(1);
    expect(s.stage.overlayModel().handlesFor).toEqual({ x: 4, y: 54, w: 86, h: 10 });
    s.stop();
  });

  it("arrow keys nudge the selection by one pixel and Shift by eight, coalesced into one step", async () => {
    const s = await setup();
    s.stage.pointerDown(s.ptr(16, 48));
    s.stage.pointerUp();
    expect(s.stage.key({ key: "ArrowRight", shiftKey: false })).toBe(true);
    expect(s.stage.key({ key: "ArrowRight", shiftKey: false })).toBe(true);
    expect(s.stage.key({ key: "ArrowDown", shiftKey: true })).toBe(true);
    expect(s.stage.key({ key: "a", shiftKey: false })).toBe(false);
    expect(findNode(s.doc.file.value, { owner: "Hud", id: "ghost" })!.props.at).toEqual({ t: "vec", x: 12, y: 50 });
    expect(s.stage.host.rectOf("ghost")).toEqual({ x: 12, y: 50, w: 12, h: 12 });
    s.stop();
  });

  it("structural edits rebuild the scene, once per frame, and keep the picture until the new one is ready", async () => {
    const s = await setup();
    const before = s.stage.host.player;
    s.doc.run("Delete", [{ t: "removeNode", node: { owner: "Hud", id: "entities" } }]);
    s.doc.run("Delete", [{ t: "removeNode", node: { owner: "Hud", id: "hp_label" } }]);
    expect(s.stage.host.player).toBe(before);
    await s.stage.idle();
    expect(s.mount).toHaveBeenCalledTimes(2);
    expect(s.stage.host.player).not.toBe(before);
    expect(s.stage.host.player!.scene.find("entities")).toBeNull();
    expect(s.editor.stats.value.entities).toBe(11);
    s.stop();
  });

  it("field and property edits patch in place: no rebuild", async () => {
    const s = await setup();
    s.doc.run("Edit", [
      { t: "setField", at: { owner: "Hud", id: "main", index: 2 }, key: "strength", value: { t: "num", v: 0.6 } },
      { t: "setProp", node: { owner: "Hud", id: "hp_label" }, key: "text", value: { t: "str", v: "LIFE" } },
    ]);
    await s.stage.idle();
    expect(s.mount).toHaveBeenCalledTimes(1);
    expect(s.stage.host.player!.scene.find("hp_label")!.text).toBe("LIFE");
    const scan = s.stage.host.player!.scene.find("main")!.components.find((c) => c.__info.schema.type === "Scanlines") as unknown as { strength: number };
    expect(scan.strength).toBe(0.6);
    s.doc.run("Default", [{ t: "replaceVmProp", vm: "Player", index: 1, prop: { kind: "viewmodel-prop", name: "hp", type: "number", default: { t: "num", v: 30 }, range: { min: 0, max: 100 }, span: { line: 1, col: 1, len: 0 }, comments: [] } }]);
    await s.stage.idle();
    expect(s.mount).toHaveBeenCalledTimes(1);
    expect(s.stage.host.player!.scene.viewModels.get("Player")!.get("hp")).toBe(30);
    s.stop();
  });

  it("the post-fx toggle rebuilds without the post components; a palette preset swaps the colors in place", async () => {
    const s = await setup();
    const types = () => s.stage.host.player!.scene.find("main")!.components.map((c) => c.__info.schema.type);
    expect(types()).toContain("Scanlines");
    s.stage.model.fx.value = false;
    await s.stage.idle();
    expect(s.mount).toHaveBeenCalledTimes(2);
    expect(types()).not.toContain("Scanlines");
    const lut = () => [...s.stage.host.player!.assets.lutRow(0)].join(",");
    const before = lut();
    s.editor.preset.value = "dusk";
    expect(lut()).not.toBe(before);
    s.editor.preset.value = "artboard";
    expect(lut()).toBe(before);
    s.stop();
  });

  it("zoom commands, Ctrl+wheel and Space+drag pan", async () => {
    const s = await setup();
    const m = s.stage.model;
    expect(m.zoom.value).toBe(7);
    s.editor.run("zoomIn");
    expect(m.zoom.value).toBe(8);
    s.editor.run("zoomOut");
    s.editor.run("zoomOut");
    expect(m.zoom.value).toBe(6);
    expect(s.stage.wheel(s.ptr(10, 10), -100, true)).toBe(true);
    expect(m.zoom.value).toBe(7);
    expect(s.stage.wheel(s.ptr(10, 10), -100, false)).toBe(false);
    s.editor.run("zoomFit");
    expect(m.fitted.value).toBe(true);
    const panX = m.panX.value;
    s.editor.space.down();
    s.stage.pointerDown(s.ptr(10, 10));
    s.stage.pointerMove({ ...s.ptr(10, 10), x: s.ptr(10, 10).x + 40, y: s.ptr(10, 10).y + 12 });
    s.stage.pointerUp();
    expect(m.panX.value).toBe(panX + 40);
    expect(m.fitted.value).toBe(false);
    expect(s.editor.space.up()).toBe(false);
    expect(s.doc.dirty.value).toBe(false);
    s.stop();
  });

  it("shows a prefab on a preview artboard, and selecting its root selects the prefab", async () => {
    const s = await setup();
    s.project.scope.value = "Gem";
    await s.stage.idle();
    const p = s.stage.host.player!;
    expect(p.artboard).toBe("PrefabPreview");
    expect([p.scene.width, p.scene.height]).toEqual([32, 32]);
    const r = s.stage.host.rectOf("prefab_root")!;
    // Centered in the 32x32 preview.
    expect(r).toMatchObject({ x: 13, y: 13, w: 5, h: 5 });
    s.stage.pointerDown(s.ptr(15, 15));
    s.stage.pointerUp();
    expect(s.project.selection.items.value).toEqual([{ kind: "prefab", name: "Gem" }]);
    s.project.scope.value = null;
    await s.stage.idle();
    expect(s.stage.host.player!.artboard).toBe("Hud");
    s.stop();
  });

  it("collider overlay comes from the document and follows an edit", async () => {
    const s = await setup();
    s.stage.model.colliders.value = true;
    const shapes = () => s.stage.overlayModel().colliders;
    expect(shapes().map((c) => [c.x, c.y, c.w, c.h])).toEqual([[0, 54, 96, 10], [11, 43, 10, 11]]);
    s.doc.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 20, y: 40 } }]);
    expect(shapes().map((c) => [c.x, c.y])).toEqual([[0, 54], [21, 41]]);
    s.stage.model.colliders.value = false;
    expect(shapes()).toEqual([]);
    s.stop();
  });

  it("an unrunnable file reports the problem and keeps the last good picture", async () => {
    const s = await setup();
    const good = s.stage.host.player;
    const at = s.doc.file.value.decls.findIndex((d) => d.kind === "sprite" && d.name === "ghost");
    s.doc.run("Break", [{ t: "removeDecl", index: at }]);
    await s.stage.idle();
    expect(s.stage.host.player).toBe(good);
    expect(s.stage.problem.value).toContain("The stage cannot run this file");
    s.stop();
  });

  it("stop then start again (React StrictMode) mounts a fresh host and keeps following the document", async () => {
    const s = await setup();
    const first = s.stage.host.player!;
    s.stop();
    expect(s.stage.host.player).toBeNull();
    const stop2 = s.stage.start();
    s.stage.model.setViewport(800, 500, 1);
    await s.stage.idle();
    expect(s.mount).toHaveBeenCalledTimes(2);
    const second = s.stage.host.player!;
    expect(second).not.toBe(first);
    expect(second.playing).toBe(false);
    s.stage.pointerDown(s.ptr(16, 48));
    s.stage.pointerMove(s.ptr(20, 50));
    s.stage.pointerUp();
    await s.stage.idle();
    expect(s.doc.text()).toContain("sprite ghost at 14,44");
    stop2();
    expect(s.stage.host.player).toBeNull();
  });});
