import fc from "fast-check";
import { signal } from "@preact/signals-react";
import { describe, expect, it, vi } from "vitest";
import type { TimelineNode, Value } from "@griddle/lang";
import { hudEditor } from "../test-editor";
import type { Editor } from "../app/editor";
import type { OnionGhost } from "../stage/overlay";
import type { StageController } from "../stage/stage-controller";
import { ManualClock } from "./test-clock";
import { autoKey } from "./auto-key";
import { gridKey } from "./grid-keys";
import { GridGesture } from "./grid-gesture";
import { TimelineController } from "./timeline-controller";
import { ONION_MAX } from "./state";
import { keyId, valueAt } from "./timeline-model";
import type { GridView } from "./grid-layout";

const num = (v: number): Value => ({ t: "num", v });

function setup(opts: { animate?: boolean } = {}) {
  const h = hudEditor();
  const clock = new ManualClock();
  const ctl = new TimelineController(h.editor, clock);
  if (opts.animate !== false) h.editor.layout.mode.value = "animate";
  const stop = ctl.start();
  const doc = h.project.activeDoc.value!;
  const tl = (name = "idle_float"): TimelineNode => doc.file.value.decls.find((d): d is TimelineNode => d.kind === "timeline" && d.name === name)!;
  return { ...h, ctl, clock, stop, doc, tl, a: h.editor.animate };
}

describe("the open timeline", () => {
  it("is the first one of the file, and stays a timeline the file has", () => {
    const s = setup();
    expect(s.a.timeline.value).toBe("idle_float");
    expect(s.ctl.timelines.value.map((t) => t.name)).toEqual(["idle_float", "hurt_flash", "low_blink"]);
    s.ctl.open("hurt_flash");
    expect(s.a.timeline.value).toBe("hurt_flash");
    expect(s.a.frame.value).toBe(0);
    s.ctl.open("nope");
    expect(s.a.timeline.value).toBe("hurt_flash");
    s.stop();
  });

  it("keeps the playhead inside the timeline when it gets shorter, and drops selected keys that no longer exist", () => {
    const s = setup();
    s.ctl.scrub(15);
    expect(s.a.frame.value).toBe(15);
    s.ctl.scrub(99);
    expect(s.a.frame.value).toBe(15);
    s.ctl.scrub(-4);
    expect(s.a.frame.value).toBe(0);
    s.ctl.selectKeys([{ track: 0, frame: 12 }]);
    s.ctl.scrub(15);
    s.ctl.setProps({ frames: 8 });
    expect(s.a.frame.value).toBe(7);
    expect(s.a.keys.value.size).toBe(0);
    s.stop();
  });

  it("any sequence of scrubs leaves the playhead in range", () => {
    const s = setup();
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -50, max: 50 }), { maxLength: 20 }), (frames) => {
        for (const f of frames) s.ctl.scrub(f);
        expect(s.a.frame.value).toBeGreaterThanOrEqual(0);
        expect(s.a.frame.value).toBeLessThan(s.tl().frames);
      }),
    );
    s.stop();
  });
});

describe("edits are commands", () => {
  it("adding a key holds the track's value, selects the key, and is one undo step", () => {
    const s = setup();
    const before = s.doc.text();
    const depth = s.doc.history.depth;
    expect(s.ctl.addKey(0, 6)).toBe(true);
    expect(valueAt(s.tl().tracks[0]!, 6)).toEqual(num(1));
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 4, 6, 8, 12]);
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 6 }]);
    expect(s.doc.history.depth).toBe(depth + 1);
    s.doc.undo();
    expect(s.doc.text()).toBe(before);
    s.stop();
  });

  it("a key on a frame that has one only selects it", () => {
    const s = setup();
    const depth = s.doc.history.depth;
    expect(s.ctl.addKey(0, 4)).toBe(false);
    expect(s.doc.history.depth).toBe(depth);
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 4 }]);
    expect(s.ctl.addKey(0, 99)).toBe(false);
    expect(s.ctl.addKey(9, 1)).toBe(false);
    s.stop();
  });

  it("deleting removes the selected keys, or the one under the cell, in one step", () => {
    const s = setup();
    const before = s.doc.text();
    s.ctl.selectKeys([{ track: 0, frame: 4 }, { track: 1, frame: 8 }]);
    expect(s.ctl.deleteSelected()).toBe(true);
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 8, 12]);
    expect(s.tl().tracks[1]!.keys.map((k) => k.frame)).toEqual([0]);
    expect(s.a.keys.value.size).toBe(0);
    s.doc.undo();
    expect(s.doc.text()).toBe(before);
    s.ctl.moveCell(0, 8);
    expect(s.ctl.deleteSelected()).toBe(true);
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 4, 12]);
    s.ctl.moveCell(0, 9);
    expect(s.ctl.deleteSelected()).toBe(false);
    s.stop();
  });

  it("moving keys moves the selection with them; a copy leaves the originals; both are one step", () => {
    const s = setup();
    const before = s.doc.text();
    s.ctl.selectKeys([{ track: 0, frame: 4 }, { track: 0, frame: 8 }]);
    expect(s.ctl.moveSelected(2)).toBe(2);
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 6, 10, 12]);
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 6 }, { track: 0, frame: 10 }]);
    s.doc.undo();
    expect(s.doc.text()).toBe(before);
    s.ctl.selectKeys([{ track: 0, frame: 0 }]);
    expect(s.ctl.moveSelected(1, true)).toBe(1);
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 1, 4, 8, 12]);
    expect(s.ctl.moveSelected(0)).toBe(0);
    s.stop();
  });

  it("any sequence of controller edits followed by that many undos restores the file", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom("add", "delete", "move", "copy", "track", "props"), fc.nat(1), fc.nat(15), fc.integer({ min: -4, max: 4 })), { maxLength: 10 }), (steps) => {
        const s = setup();
        const before = s.doc.text();
        const depth = s.doc.history.depth;
        for (const [kind, track, frame, delta] of steps) {
          switch (kind) {
            case "add":
              s.ctl.addKey(track, frame);
              break;
            case "delete":
              s.ctl.selectKeys([{ track, frame }]);
              s.ctl.deleteSelected();
              break;
            case "move":
              s.ctl.moveSelected(delta);
              break;
            case "copy":
              s.ctl.moveSelected(delta, true);
              break;
            case "track":
              s.ctl.addTrack("moon", frame % 2 === 0 ? "x" : "visible");
              break;
            case "props":
              s.ctl.setProps({ frames: 4 + frame, loop: delta > 0 });
              break;
          }
        }
        while (s.doc.history.depth > depth) s.doc.undo();
        expect(s.doc.text()).toBe(before);
        s.stop();
      }),
      { numRuns: 40 },
    );
  });

  it("tracks: add, remove, and the addable ones are the selected node's properties without a track", () => {
    const s = setup();
    s.project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]);
    const addable = s.ctl.addableTracks().map((t) => `${t.node}.${t.prop}`);
    expect(addable).toContain("ghost.x");
    expect(addable).toContain("ghost.visible");
    expect(addable).not.toContain("ghost.frame");
    expect(s.ctl.addTrack("ghost", "x")).toBe(true);
    expect(s.ctl.addableTracks().map((t) => `${t.node}.${t.prop}`)).not.toContain("ghost.x");
    expect(s.tl().tracks.map((t) => `${t.node}.${t.prop}`)).toEqual(["ghost.frame", "moon.y", "ghost.x"]);
    expect(s.ctl.addTrack("ghost", "x")).toBe(false);
    expect(s.ctl.removeTrack(2)).toBe(true);
    expect(s.ctl.removeTrack(9)).toBe(false);
    s.stop();
  });

  it("a new timeline gets a free name, is opened, and the machine declarations stay after it", () => {
    const s = setup();
    expect(s.ctl.newTimeline()).toBe("anim");
    expect(s.a.timeline.value).toBe("anim");
    expect(s.ctl.newTimeline()).toBe("anim_2");
    const kinds = s.doc.file.value.decls.map((d) => d.kind);
    expect(kinds.lastIndexOf("timeline")).toBeLessThan(kinds.indexOf("machine"));
    expect(s.doc.problems.value.filter((d) => d.severity === "error")).toEqual([]);
    s.stop();
  });

});

describe("describeCell: what a screen reader says", () => {
  it("names the track, the frame, and the key value or what holds", () => {
    const s = setup();
    expect(s.ctl.describeCell({ track: 0, frame: 4 })).toBe("ghost frame, frame 4, key value 1");
    expect(s.ctl.describeCell({ track: 0, frame: 5 })).toBe("ghost frame, frame 5, holds 1");
    expect(s.ctl.describeCell({ track: 1, frame: 3 })).toBe("moon y, frame 3, key value 0".replace("key value 0", "holds 0"));
    expect(s.ctl.describeCell({ track: 7, frame: 1 })).toBe("frame 1, no tracks");
    s.ctl.addTrack("ghost", "x");
    expect(s.ctl.describeCell({ track: 2, frame: 3 })).toBe("ghost x, frame 3, no key");
    s.stop();
  });
});

describe("keyboard", () => {
  const press = (s: ReturnType<typeof setup>, key: string, mods: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }> = {}) => gridKey(s.ctl, { key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...mods });

  it("arrows move the cell and the playhead, , and . step the playhead, Home and End jump to the ends", () => {
    const s = setup();
    press(s, "ArrowRight");
    press(s, "ArrowRight");
    expect(s.ctl.cell.value).toEqual({ track: 0, frame: 2 });
    expect(s.a.frame.value).toBe(2);
    press(s, "ArrowDown");
    expect(s.ctl.cell.value).toEqual({ track: 1, frame: 2 });
    press(s, "ArrowDown");
    press(s, "ArrowDown");
    expect(s.ctl.cell.value.track).toBe(1);
    press(s, "ArrowUp");
    expect(s.ctl.cell.value.track).toBe(0);
    press(s, ".");
    expect(s.a.frame.value).toBe(3);
    press(s, ",");
    press(s, ",");
    expect(s.a.frame.value).toBe(1);
    press(s, "End");
    expect(s.a.frame.value).toBe(15);
    press(s, "Home");
    expect(s.a.frame.value).toBe(0);
    press(s, "PageDown");
    expect(s.a.frame.value).toBe(8);
    press(s, "PageUp");
    press(s, "PageUp");
    expect(s.a.frame.value).toBe(0);
    s.stop();
  });

  it("K adds a key on the focused track at the playhead, Delete removes it", () => {
    const s = setup();
    for (let i = 0; i < 6; i++) press(s, "ArrowRight");
    expect(press(s, "k")).toBe(true);
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 4, 6, 8, 12]);
    expect(press(s, "Delete")).toBe(true);
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 4, 8, 12]);
    expect(press(s, "k", { ctrlKey: true })).toBe(false);
    s.stop();
  });

  it("Ctrl+arrows jump between keys, Enter selects the key, Alt+arrows move the selected keys", () => {
    const s = setup();
    press(s, "ArrowRight", { ctrlKey: true });
    expect(s.a.frame.value).toBe(4);
    press(s, "ArrowRight", { ctrlKey: true });
    expect(s.a.frame.value).toBe(8);
    press(s, "ArrowLeft", { ctrlKey: true });
    expect(s.a.frame.value).toBe(4);
    press(s, "Enter");
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 4 }]);
    press(s, "ArrowRight", { altKey: true });
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 5, 8, 12]);
    press(s, "ArrowLeft", { altKey: true, shiftKey: true });
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 4, 5, 8, 12]);
    s.stop();
  });

  it("Shift+arrows select a box of keys from where Shift started, plain arrows end it, Ctrl+A selects all", () => {
    const s = setup();
    press(s, "ArrowRight", { shiftKey: true });
    press(s, "ArrowRight", { shiftKey: true });
    press(s, "ArrowRight", { shiftKey: true });
    press(s, "ArrowRight", { shiftKey: true });
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 0 }, { track: 0, frame: 4 }]);
    press(s, "ArrowDown", { shiftKey: true });
    expect(s.ctl.selectedRefs().map((r) => r.track)).toContain(1);
    press(s, "ArrowLeft");
    expect(s.ctl.anchor).toBeNull();
    press(s, "a", { ctrlKey: true });
    expect(s.a.keys.value.size).toBe(s.tl().tracks.reduce((n, t) => n + t.keys.length, 0));
    expect(press(s, "Escape")).toBe(true);
    expect(s.a.keys.value.size).toBe(0);
    s.stop();
  });

  it("Space toggles the preview and Escape stops it; other keys are left alone", () => {
    const s = setup();
    expect(press(s, " ")).toBe(true);
    expect(s.a.preview.value).toBe("timeline");
    expect(press(s, "Escape")).toBe(true);
    expect(s.a.preview.value).toBe("off");
    expect(press(s, "x")).toBe(false);
    expect(press(s, "Tab")).toBe(false);
    s.stop();
  });
});

describe("pointer gestures", () => {
  const view: GridView = { scrollX: 0, scrollY: 0, width: 600, height: 120 };
  const mods = { shift: false, ctrl: false, alt: false };
  // A cell is 14 x 24 CSS pixels: frame f is at x = 14 f .. 14 f + 13, track t at y = 24 t .. 24 t + 23.
  const at = (frame: number, track: number): [number, number] => [frame * 14 + 7, track * 24 + 12];

  it("pressing a key selects it and moves the playhead; dragging moves it in whole frames, as one command", () => {
    const s = setup();
    const g = new GridGesture(s.ctl, () => view);
    const before = s.doc.text();
    const depth = s.doc.history.depth;
    g.down(...at(4, 0), mods);
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 4 }]);
    expect(s.a.frame.value).toBe(4);
    g.move(...at(5, 0));
    expect(g.drag.value).toMatchObject({ delta: 1, copy: false });
    g.move(...at(6, 1));
    expect(g.drag.value!.delta).toBe(2);
    expect(s.doc.history.depth).toBe(depth);
    g.up();
    expect(g.drag.value).toBeNull();
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 6, 8, 12]);
    expect(s.doc.history.depth).toBe(depth + 1);
    s.doc.undo();
    expect(s.doc.text()).toBe(before);
    s.stop();
  });

  it("the drag is clamped to the timeline, and Alt copies", () => {
    const s = setup();
    const g = new GridGesture(s.ctl, () => view);
    g.down(...at(12, 0), mods);
    g.move(...at(40, 0));
    expect(g.drag.value!.delta).toBe(3);
    g.up();
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 4, 8, 15]);
    g.down(...at(0, 0), { ...mods, alt: true });
    g.move(...at(2, 0));
    expect(g.drag.value).toMatchObject({ delta: 2, copy: true });
    g.up();
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 2, 4, 8, 15]);
    s.stop();
  });

  it("pressing one of several selected keys moves them all; a click without a drag narrows to that one", () => {
    const s = setup();
    const g = new GridGesture(s.ctl, () => view);
    s.ctl.selectKeys([{ track: 0, frame: 4 }, { track: 0, frame: 8 }]);
    g.down(...at(4, 0), mods);
    g.move(...at(5, 0));
    g.up();
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 5, 9, 12]);
    s.ctl.selectKeys([{ track: 0, frame: 5 }, { track: 0, frame: 9 }]);
    g.down(...at(5, 0), mods);
    g.up();
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 5 }]);
    s.stop();
  });

  it("Shift toggles a key in the selection", () => {
    const s = setup();
    const g = new GridGesture(s.ctl, () => view);
    g.down(...at(4, 0), mods);
    g.up();
    g.down(...at(8, 0), { ...mods, shift: true });
    g.up();
    expect(s.ctl.selectedRefs()).toHaveLength(2);
    g.down(...at(4, 0), { ...mods, shift: true });
    g.up();
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 8 }]);
    s.stop();
  });

  it("a click on an empty cell adds a key there; a drag from it draws a box that selects the keys inside", () => {
    const s = setup();
    const g = new GridGesture(s.ctl, () => view);
    g.down(...at(2, 0), mods);
    g.up();
    expect(s.tl().tracks[0]!.keys.map((k) => k.frame)).toEqual([0, 2, 4, 8, 12]);
    g.down(...at(3, 0), mods);
    g.move(...at(9, 1));
    expect(g.box.value).not.toBeNull();
    g.up();
    expect(g.box.value).toBeNull();
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 4 }, { track: 0, frame: 8 }, { track: 1, frame: 8 }]);
    expect(s.tl().tracks[0]!.keys).toHaveLength(5);
    s.stop();
  });

  it("a press below the tracks starts a box and a click there clears the selection; cancel changes nothing", () => {
    const s = setup();
    const g = new GridGesture(s.ctl, () => view);
    s.ctl.selectKeys([{ track: 0, frame: 4 }]);
    g.down(100, 100, mods);
    g.cancel();
    expect(s.ctl.selectedRefs()).toHaveLength(1);
    g.down(100, 100, mods);
    g.up();
    expect(s.ctl.selectedRefs()).toHaveLength(0);
    g.down(...at(0, 0), mods);
    g.up();
    expect(g.active).toBe(false);
    s.stop();
  });

  it("scrolling is taken into account", () => {
    const s = setup();
    const g = new GridGesture(s.ctl, () => ({ ...view, scrollX: 14 * 4 }));
    g.down(7, 12, mods);
    g.up();
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 4 }]);
    s.stop();
  });
});

describe("auto-key", () => {
  const move = (x: number, y: number) => ({ t: "setProp" as const, node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec" as const, x, y } });

  it("with record on in Animate mode, a property edit becomes keys at the playhead and the node itself is untouched", () => {
    const s = setup();
    s.a.record.value = true;
    s.ctl.scrub(6);
    const before = s.doc.text();
    const depth = s.doc.history.depth;
    expect(s.doc.run("Move", [move(30, 50)])).toBe(true);
    const tl = s.tl();
    const keyOf = (prop: string) => tl.tracks.find((t) => t.node === "ghost" && t.prop === prop)!.keys.find((k) => k.frame === 6)!.value;
    // position keys are offsets from the ghost's own position (10,42)
    expect(keyOf("x")).toEqual(num(20));
    expect(keyOf("y")).toEqual(num(8));
    expect(s.doc.text()).toContain("sprite ghost at 10,42");
    expect(s.doc.history.depth).toBe(depth + 1);
    s.doc.undo();
    expect(s.doc.text()).toBe(before);
    s.stop();
  });

  it("only what changed is keyed: moving along x keys x, and y when it has a track already", () => {
    const s = setup();
    s.a.record.value = true;
    s.ctl.scrub(3);
    s.doc.run("Move", [move(30, 42)]);
    let props = s.tl().tracks.filter((t) => t.node === "ghost").map((t) => t.prop);
    expect(props).toEqual(["frame", "x"]);
    s.ctl.addTrack("ghost", "y");
    s.doc.run("Move", [move(31, 42)]);
    props = s.tl().tracks.filter((t) => t.node === "ghost").map((t) => t.prop);
    expect(props).toEqual(["frame", "x", "y"]);
    expect(valueAt(s.tl().tracks.find((t) => t.node === "ghost" && t.prop === "y")!, 3)).toEqual(num(0));
    s.stop();
  });

  it("is off when record is off, outside Animate mode, and for edits of anything but a node property", () => {
    const s = setup();
    s.doc.run("Move", [move(1, 2)]);
    expect(s.tl().tracks.some((t) => t.prop === "x")).toBe(false);
    s.a.record.value = true;
    s.editor.layout.mode.value = "design";
    s.doc.run("Move", [move(3, 4)]);
    expect(s.tl().tracks.some((t) => t.prop === "x")).toBe(false);
    s.editor.layout.mode.value = "animate";
    s.doc.run("Rename", [{ t: "renameNode", node: { owner: "Hud", id: "moon" }, to: "moon2" }]);
    expect(s.doc.text()).toContain("moon2");
    s.stop();
  });

  it("undo and redo apply the recorded keys, not another rewrite", () => {
    const s = setup();
    s.a.record.value = true;
    s.ctl.scrub(2);
    s.doc.run("Move", [move(9, 9)]);
    const after = s.doc.text();
    s.doc.undo();
    s.doc.redo();
    expect(s.doc.text()).toBe(after);
    s.stop();
  });

  it("autoKey is a pure function of the operations and the context", () => {
    const s = setup();
    const ctx = { file: s.doc.file.value, owner: "Hud", timeline: "idle_float", frame: 5 };
    const ops = [move(20, 42)];
    const out = autoKey(ops, ctx);
    expect(out).toEqual([{ t: "setKey", timeline: "idle_float", node: "ghost", prop: "x", frame: 5, value: num(10) }]);
    expect(autoKey(ops, { ...ctx, frame: 99 })).toBe(ops);
    expect(autoKey(ops, { ...ctx, timeline: "nope" })).toBe(ops);
    expect(autoKey(ops, { ...ctx, owner: "Other" })).toBe(ops);
    const text: typeof ops = [{ ...move(0, 0), key: "text", value: { t: "str", v: "x" } } as never];
    expect(autoKey(text, ctx)).toBe(text);
    const unset = [{ ...move(0, 0), value: null }];
    expect(autoKey(unset as never, ctx)).toBe(unset);
    s.stop();
  });

  it("a text, sprite or color edit becomes a key of the matching kind", () => {
    const s = setup();
    const ctx = { file: s.doc.file.value, owner: "Hud", timeline: "hurt_flash", frame: 2 };
    const msg = (key: string, value: Value) => ({ t: "setProp" as const, node: { owner: "Hud", id: "message" }, key, value });
    expect(autoKey([msg("text", { t: "str", v: "AH" })], ctx)).toEqual([{ t: "setKey", timeline: "hurt_flash", node: "message", prop: "text", frame: 2, value: { t: "str", v: "AH" } }]);
    expect(autoKey([msg("color", { t: "ident", v: "r" })], ctx)).toEqual([{ t: "setKey", timeline: "hurt_flash", node: "message", prop: "color", frame: 2, value: { t: "ident", v: "r" } }]);
    // `sprite` is not a property of a text node, so the edit keeps its meaning.
    const bad = [msg("sprite", { t: "ident", v: "fill" })];
    expect(autoKey(bad, ctx)).toBe(bad);
    s.stop();
  });
});

describe("previewing a timeline alone", () => {
  it("advances the playhead at the timeline's frame rate, loops, and stop returns to where it started", () => {
    const s = setup();
    s.ctl.scrub(2);
    s.ctl.togglePreview();
    expect(s.a.preview.value).toBe("timeline");
    s.clock.advance(250);
    expect(s.a.frame.value).toBe(4);
    s.clock.advance(250);
    expect(s.a.frame.value).toBe(6);
    // 16 frames at 8 fps: after 2 seconds it has wrapped around.
    s.clock.advance(2000);
    expect(s.a.frame.value).toBe(6 + 16 - 16);
    s.ctl.togglePreview();
    expect(s.a.preview.value).toBe("off");
    expect(s.a.frame.value).toBe(2);
    expect(s.clock.pending).toBe(0);
    s.stop();
  });

  it("a timeline that does not loop stops on its last frame", () => {
    const s = setup();
    s.ctl.open("hurt_flash");
    expect(s.tl("hurt_flash").loop).toBe(false);
    s.ctl.togglePreview();
    s.clock.advance(2000);
    expect(s.a.frame.value).toBe(7);
    expect(s.a.preview.value).toBe("off");
    s.stop();
  });

  it("scrubbing pauses the preview, and the preview cannot start while the scene plays", () => {
    const s = setup();
    s.ctl.togglePreview();
    s.clock.advance(125);
    s.ctl.scrub(9);
    expect(s.a.preview.value).toBe("off");
    expect(s.a.frame.value).toBe(9);
    s.clock.advance(1000);
    expect(s.a.frame.value).toBe(9);
    s.editor.play.state.value = "playing";
    s.ctl.togglePreview();
    expect(s.a.preview.value).toBe("off");
    s.editor.play.state.value = "stopped";
    s.stop();
  });

  it("any amount of time leaves the playhead inside the timeline", () => {
    const s = setup();
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 700 }), { minLength: 1, maxLength: 12 }), (steps) => {
        s.ctl.scrub(0);
        s.ctl.startTimelinePreview();
        for (const ms of steps) {
          s.clock.advance(ms);
          expect(s.a.frame.value).toBeGreaterThanOrEqual(0);
          expect(s.a.frame.value).toBeLessThan(16);
        }
        s.ctl.stopPreview(false);
      }),
    );
    s.stop();
  });
});

// ------------------------------------------------------------------ the stage, with a fake

/** A stage that records what the dock asks of it. */
function fakeStage(editor: Editor) {
  const calls: string[] = [];
  const swaps = signal(0);
  let pose: { name: string; frame: number } | null = null;
  const ghostsAt = vi.fn((_name: string, frames: readonly number[], _id: string, restore: number): (OnionGhost | null)[] =>
    frames.map((f) => ({ rect: { x: f, y: 0, w: 2, h: 2 }, mask: null, offset: f - restore })),
  );
  const host = {
    get pose() {
      return pose;
    },
    scrub: (name: string, frame: number) => {
      calls.push(`scrub ${name} ${frame}`);
      pose = { name, frame };
      return true;
    },
    clearScrub: () => {
      pose = null;
    },
    ghostsAt,
    player: null,
  };
  const stage = {
    host,
    swaps,
    poseBase: null,
    restorePose: () => {
      calls.push("restore");
      pose = null;
    },
    refresh: () => undefined,
  };
  editor.stage.value = stage as unknown as StageController;
  return { calls, swaps, ghostsAt, stage };
}

describe("the pose on the stage", () => {
  it("shows the timeline at the playhead while the Timeline tab of Animate mode is open, and restores the rest pose on leaving", () => {
    const s = setup();
    const f = fakeStage(s.editor);
    f.calls.length = 0;
    s.ctl.scrub(3);
    expect(f.calls.at(-1)).toBe("scrub idle_float 3");
    s.ctl.scrub(5);
    expect(f.calls.at(-1)).toBe("scrub idle_float 5");
    // Another tab: the rest pose is back.
    s.a.tab.value = "machine";
    expect(f.calls.at(-1)).toBe("restore");
    const n = f.calls.length;
    s.ctl.scrub(6);
    expect(f.calls.length).toBe(n);
    s.a.tab.value = "timeline";
    expect(f.calls.at(-1)).toBe("scrub idle_float 6");
    s.editor.layout.mode.value = "design";
    expect(f.calls.at(-1)).toBe("restore");
    s.stop();
  });

  it("shows the pose again on a scene that was rebuilt", () => {
    const s = setup();
    const f = fakeStage(s.editor);
    s.ctl.scrub(4);
    f.calls.length = 0;
    f.stage.host.clearScrub();
    f.swaps.value++;
    expect(f.calls).toEqual(["scrub idle_float 4"]);
    s.stop();
  });

  it("stopping the dock restores the rest pose and clears the onion skins", () => {
    const s = setup();
    const f = fakeStage(s.editor);
    s.ctl.scrub(1);
    s.stop();
    expect(f.calls.at(-1)).toBe("restore");
    expect(s.a.ghosts.value).toEqual([]);
  });
});

describe("onion skins", () => {
  it("are drawn for the selected node at the frames around the playhead, inside the timeline", () => {
    const s = setup();
    const f = fakeStage(s.editor);
    s.project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]);
    s.ctl.scrub(4);
    expect(s.a.ghosts.value).toEqual([]);
    s.ctl.setOnion({ on: true, before: 2, after: 1 });
    expect(f.ghostsAt).toHaveBeenLastCalledWith("idle_float", [2, 3, 5], "ghost", 4);
    expect(s.a.ghosts.value.map((g) => g.offset)).toEqual([-2, -1, 1]);
    s.ctl.scrub(0);
    expect(f.ghostsAt).toHaveBeenLastCalledWith("idle_float", [1], "ghost", 0);
    s.ctl.scrub(15);
    expect(f.ghostsAt).toHaveBeenLastCalledWith("idle_float", [13, 14], "ghost", 15);
    s.ctl.setOnion({ on: false });
    expect(s.a.ghosts.value).toEqual([]);
    s.stop();
  });

  it("need a selected node of the open artboard, and never ask for more than the limit", () => {
    const s = setup();
    const f = fakeStage(s.editor);
    s.ctl.setOnion({ on: true, before: 99, after: -3 });
    expect(s.a.onion.value).toEqual({ on: true, before: ONION_MAX, after: 0 });
    expect(s.a.ghosts.value).toEqual([]);
    s.project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]);
    s.ctl.scrub(8);
    expect(f.ghostsAt).toHaveBeenLastCalledWith("idle_float", [4, 5, 6, 7], "ghost", 8);
    s.project.selection.clear();
    expect(s.a.ghosts.value).toEqual([]);
    s.stop();
  });
});

describe("keys of the selection set", () => {
  it("key ids identify a track and a frame", () => {
    const s = setup();
    s.ctl.selectKeys([{ track: 1, frame: 8 }]);
    expect(s.a.keys.value.has(keyId(1, 8))).toBe(true);
    s.ctl.selectKeys([{ track: 1, frame: 8 }], "toggle");
    expect(s.a.keys.value.size).toBe(0);
    s.ctl.selectKeys([{ track: 1, frame: 8 }], "add");
    s.ctl.selectKeys([{ track: 0, frame: 4 }], "add");
    expect(s.ctl.selectedRefs()).toEqual([{ track: 0, frame: 4 }, { track: 1, frame: 8 }]);
    s.stop();
  });
});
