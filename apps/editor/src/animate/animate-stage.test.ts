/**
 * The animate dock against the real runtime on the stage (no browser): the pose of a timeline at the playhead, onion skins, the
 * rest pose coming back, and the machine preview reporting the active state and the transition that fired.
 */
import { describe, expect, it, vi } from "vitest";
import { tryMount } from "@griddle/runtime";
import { TestContainer, testPage } from "../../../../packages/runtime/src/test-support";
import { hudEditor } from "../test-editor";
import { StageController, type ControllerDeps } from "../stage/stage-controller";
import { paintOverlay, type Ctx2D, type OnionGhost, type OverlayModel } from "../stage/overlay";
import { ManualClock } from "./test-clock";
import { TimelineController } from "./timeline-controller";

async function setup() {
  const h = hudEditor();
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
  const stopStage = stage.start();
  h.editor.stage.value = stage;
  stage.model.setViewport(800, 500, 1);
  await stage.idle();
  const clock = new ManualClock();
  const ctl = new TimelineController(h.editor, clock);
  h.editor.layout.mode.value = "animate";
  const stop = ctl.start();
  const scene = () => stage.host.player!.scene;
  const node = (id: string) => scene().find(id)!;
  return {
    ...h,
    t,
    stage,
    ctl,
    clock,
    scene,
    node,
    a: h.editor.animate,
    done: async () => {
      stop();
      await stage.idle();
      stopStage();
    },
  };
}

describe("the pose at the playhead", () => {
  it("scrubbing writes every track's held value to the scene, and moving the playhead changes the pose", async () => {
    const s = await setup();
    expect(s.stage.host.pose).toEqual({ name: "idle_float", frame: 0 });
    // idle_float: ghost.frame 0:0 4:1 8:0 12:1, moon.y 0:0 8:1 (an offset: the moon rests at y 6)
    expect(s.node("ghost").frame).toBe(0);
    s.ctl.scrub(5);
    expect(s.node("ghost").frame).toBe(1);
    expect(s.node("moon").y).toBe(6);
    s.ctl.scrub(9);
    expect(s.node("ghost").frame).toBe(0);
    expect(s.node("moon").y).toBe(7);
    s.ctl.scrub(15);
    expect(s.node("ghost").frame).toBe(1);
    await s.done();
  });

  it("draws the pose without evaluating the machine over it", async () => {
    const s = await setup();
    // The machine plays idle_float from its first tick: a redraw that evaluated it would put frame 0 back.
    s.ctl.scrub(6);
    expect(s.node("ghost").frame).toBe(1);
    s.stage.host.redraw();
    expect(s.node("ghost").frame).toBe(1);
    await s.done();
  });

  it("the pose survives an edit that rebuilds the scene, and the rest pose comes back when Animate mode is left", async () => {
    const s = await setup();
    s.ctl.scrub(9);
    const before = s.stage.host.player;
    // Adding a track is not patched in place: the scene is rebuilt.
    s.ctl.addTrack("ghost", "x");
    await s.stage.idle();
    expect(s.stage.host.player).not.toBe(before);
    expect(s.node("moon").y).toBe(7);
    expect(s.stage.host.pose).toEqual({ name: "idle_float", frame: 9 });
    s.editor.layout.mode.value = "design";
    await s.stage.idle();
    expect(s.stage.host.pose).toBeNull();
    expect(s.node("moon").y).toBe(6);
    expect(s.node("ghost").frame).toBe(0);
    await s.done();
  });

  it("every frame of every timeline can be scrubbed without error, and the pose equals the held key values", async () => {
    const s = await setup();
    for (const name of ["idle_float", "hurt_flash", "low_blink"]) {
      s.ctl.open(name);
      const tl = s.ctl.active.peek()!;
      for (let f = 0; f < tl.frames; f++) {
        s.ctl.scrub(f);
        for (const track of tl.tracks) {
          let held = null as null | (typeof track.keys)[number];
          for (const k of track.keys) if (k.frame <= f) held = k;
          const n = s.scene().find(track.node);
          if (held === null || n === null || track.prop !== "frame") continue;
          expect(n.frame).toBe(held.value.t === "num" ? held.value.v : -1);
        }
      }
    }
    await s.done();
  });
});

describe("auto-key on the stage", () => {
  it("a drag with record on starts from where the node is shown at the playhead and writes keys, not the node's own position", async () => {
    const s = await setup();
    const doc = s.project.activeDoc.value!;
    // ghost.x is animated by offsets from its rest x 10: +10 at frame 0, +30 at frame 8 (shown at x 40).
    doc.run("Animate x", [
      { t: "setKey", timeline: "idle_float", node: "ghost", prop: "x", frame: 0, value: { t: "num", v: 10 } },
      { t: "setKey", timeline: "idle_float", node: "ghost", prop: "x", frame: 8, value: { t: "num", v: 30 } },
    ]);
    await s.stage.idle();
    s.ctl.scrub(8);
    expect(s.node("ghost").x).toBe(40);
    s.a.record.value = true;
    s.project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]);
    const at = (x: number, y: number) => {
      const v = s.stage.model.view.value;
      return { x: (v.panX + x * v.zoom + v.zoom / 2) / v.dpr, y: (v.panY + y * v.zoom + v.zoom / 2) / v.dpr, button: 0, shift: false, ctrl: false };
    };
    const depth = doc.history.depth;
    s.stage.pointerDown(at(44, 48));
    s.stage.pointerMove(at(46, 48));
    s.stage.pointerMove(at(47, 50));
    s.stage.pointerUp();
    await s.stage.idle();
    const track = (prop: string) => doc.file.value.decls.flatMap((d) => (d.kind === "timeline" && d.name === "idle_float" ? d.tracks : [])).find((tr) => tr.node === "ghost" && tr.prop === prop)!;
    expect(track("x").keys.map((k) => [k.frame, (k.value as { v: number }).v])).toEqual([[0, 10], [8, 33]]);
    expect(track("y").keys.map((k) => [k.frame, (k.value as { v: number }).v])).toEqual([[8, 2]]);
    // The node's own position is untouched, and the whole drag is one undo step.
    expect(doc.text()).toContain("sprite ghost at 10,42");
    expect(doc.history.depth).toBe(depth + 1);
    expect(s.node("ghost").x).toBe(43);  // shown: rest 10 + offset 33
    await s.done();
  });
});

describe("onion skins from the real scene", () => {
  it("are the node's rectangle and opaque pixels at the neighbouring frames, and the scene stays on the playhead", async () => {
    const s = await setup();
    s.project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]);
    s.ctl.scrub(4);
    s.ctl.setOnion({ on: true, before: 1, after: 1 });
    const ghosts = s.a.ghosts.value;
    expect(ghosts.map((g) => g.offset)).toEqual([-1, 1]);
    for (const g of ghosts) {
      expect(g.rect).toEqual({ x: 10, y: 42, w: 12, h: 12 });
      expect(g.mask).not.toBeNull();
      expect(g.mask!.length).toBe(12 * 12);
      const lit = g.mask!.reduce((n, v) => n + v, 0);
      expect(lit).toBeGreaterThan(20);
      expect(lit).toBeLessThan(144);
    }
    // Frame 3 shows sprite frame 0 and frame 5 sprite frame 1: different silhouettes.
    expect(ghosts[0]!.mask).not.toEqual(ghosts[1]!.mask);
    expect(s.node("ghost").frame).toBe(1);
    await s.done();
  });

  it("follow the node as it moves along a track, and a hidden frame has none", async () => {
    const s = await setup();
    s.ctl.open("low_blink");
    s.project.selection.set([{ kind: "node", owner: "Hud", id: "hp_fill" }]);
    s.ctl.scrub(1);
    s.ctl.setOnion({ on: true, before: 1, after: 3 });
    // hp_fill.visible 0:1 3:0 -> hidden from frame 3: frames 0 (before) and 2 are shown, 3 and 4 are not.
    expect(s.a.ghosts.value.map((g) => g.offset)).toEqual([-1, 1]);
    await s.done();
  });
});

describe("the onion skin overlay", () => {
  class Rects implements Ctx2D {
    fillStyle: string | CanvasGradient | CanvasPattern = "";
    globalAlpha = 1;
    r: { x: number; y: number; w: number; h: number }[] = [];
    fillRect(x: number, y: number, w: number, h: number): void {
      this.r.push({ x, y, w, h });
    }
    clearRect(): void {}
  }
  const model = (onion: readonly OnionGhost[]): OverlayModel => ({
    view: { zoom: 4, panX: 0, panY: 0, dpr: 1 } as OverlayModel["view"],
    w: 16,
    h: 16,
    selection: [],
    handlesFor: null,
    hover: null,
    grid: false,
    colliders: [],
    phase: 0,
    onion,
  });

  it("is a 50% checkerboard of whole artboard pixels, the previous frames on one parity and the next on the other", () => {
    const rect = { x: 2, y: 3, w: 4, h: 4 };
    const before = new Rects();
    paintOverlay(before, model([{ rect, mask: null, offset: -1 }]));
    const after = new Rects();
    paintOverlay(after, model([{ rect, mask: null, offset: 1 }]));
    expect(before.r).toHaveLength(8);
    expect(after.r).toHaveLength(8);
    for (const r of [...before.r, ...after.r]) {
      expect(r.w).toBe(4);
      expect(r.h).toBe(4);
      expect(r.x % 4).toBe(0);
    }
    const parity = (list: Rects["r"]) => new Set(list.map((r) => (r.x / 4 + r.y / 4) & 1));
    expect(parity(before.r)).toEqual(new Set([0]));
    expect(parity(after.r)).toEqual(new Set([1]));
  });

  it("draws only the opaque pixels of a mask, and nothing for no ghosts", () => {
    const mask = new Uint8Array(16);
    mask[0] = 1;
    mask[5] = 1;
    mask[10] = 1;
    const c = new Rects();
    paintOverlay(c, model([{ rect: { x: 0, y: 0, w: 4, h: 4 }, mask, offset: -1 }]));
    // Pixels 0, 5, 10 are (0,0), (1,1), (2,2): all even parity, so all drawn.
    expect(c.r).toHaveLength(3);
    const none = new Rects();
    paintOverlay(none, model([]));
    expect(none.r).toHaveLength(0);
  });
});

describe("the machine preview", () => {
  it("runs the machine on the stage, reports the active state and the transition that fired, and Stop restores the rest pose", async () => {
    const s = await setup();
    s.ctl.togglePreview();
    expect(s.a.preview.value).toBe("timeline");
    s.ctl.stopPreview(true);
    s.a.tab.value = "machine";
    await s.stage.idle();
    s.ctl.togglePreview();
    expect(s.a.preview.value).toBe("machine");
    await s.stage.idle();
    expect(s.stage.host.player!.playing).toBe(true);
    expect(s.a.live.value.get("Hud_Logic")).toEqual({ state: "idle", transition: -1 });
    // Data from the Data panel: the player's view model.
    s.scene().viewModels.get("Player")!.set("hp", 10);
    s.t.loop.run(4);
    s.clock.advance(16);
    expect(s.a.live.value.get("Hud_Logic")).toEqual({ state: "low", transition: 1 });
    // Fire a trigger: the machine goes to hurt from any state, by the first transition.
    expect(s.ctl.fire("Player.isHurt")).toBe(true);
    s.t.loop.run(2);
    s.clock.advance(16);
    expect(s.a.live.value.get("Hud_Logic")).toEqual({ state: "hurt", transition: 0 });
    s.ctl.stopPreview(true);
    expect(s.a.preview.value).toBe("off");
    expect(s.a.live.value.size).toBe(0);
    await s.stage.idle();
    expect(s.scene().viewModels.get("Player")!.get("hp")).toBe(72);
    expect(s.stage.host.player!.playing).toBe(false);
    expect(s.clock.pending).toBe(0);
    await s.done();
  });

  it("a trigger cannot be fired when no preview runs", async () => {
    const s = await setup();
    expect(s.ctl.fire("Player.isHurt")).toBe(false);
    await s.done();
  });
});
