/** Tasks 4, 5 and 6: `mount()`, the player API, shared caches and fit, on a fake page (spec `runtime-player` R2, R3). */
import { describe, expect, it, vi } from "vitest";
import { worldOf } from "@griddle/physics";
import { formatDiagnostic } from "@griddle/lang";
import type { NodeInputs } from "@griddle/a11y";
import { encodeBundle } from "./bundle";
import type { LoadInput } from "./load";
import { chunksRequested, resetChunks } from "./chunks";
import { CONTEXT_GRACE_MS, MountError, mount, tryMount, type MountOptions, type Player } from "./player";
import { compileSource } from "./source";
import { TestCanvas, testPage, type TestPage } from "./test-support";
import { hudScripts, hudSource } from "./test-hud";

const MENU = `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
  r #ff0000
}
viewmodel Menu {
  score: number = 0
  cleared: trigger
}
artboard A 96x64 bg=k label="Menu" {
  rect start_btn at 4,4 size 30x12 fill=w {
    Accessible { role: button  label: "Start" }
  }
  rect other_btn at 40,4 size 30x12 fill=w {
    Accessible { role: button  label: "Other" }
  }
}
timeline glow 4f fps=4 loop {
  start_btn.x 0:10
}
machine Menu_Logic {
  initial idle
  state idle { }
  state glow { play glow }
  state down { }
  *    -> down when start_btn.pressed
  idle -> glow when start_btn.hovered
  glow -> idle when not start_btn.hovered
  down -> idle after end
}
`;

async function start(t: TestPage, source: LoadInput = MENU, extra: MountOptions = {}): Promise<Player> {
  const r = await tryMount(t.container.element, source, t.options({ scripts: hudScripts, ...extra }));
  if (!r.ok) throw new Error(r.diagnostics.map(formatDiagnostic).join("\n"));
  return r.player;
}

async function hud(t: TestPage, extra: MountOptions = {}): Promise<Player> {
  const player = await start(t, hudSource, extra);
  player.scene.find("entities")!.components[0]!.enabled = false;
  return player;
}

const buttonOf = (t: TestPage, label: string) => t.container.byRole("button").find((b) => b.attr("aria-label") === label || b.textContent === label)!;
const errors = (p: Player): string[] => p.diagnostics.filter((d) => d.severity === "error").map(formatDiagnostic);

describe("mount (task 4)", () => {
  it("mounts .grd text on a container: a canvas is made inside it, sized by the integer fit, and the first frame is drawn", async () => {
    const t = testPage();
    const player = await start(t);
    expect(errors(player)).toEqual([]);
    expect(t.canvases).toHaveLength(1);
    const canvas = t.canvases[0]!;
    expect(player.canvas).toBe(canvas.element);
    expect(canvas.parent).toBe(t.container);
    expect(player.kind).toBe("webgl2");
    // 480 x 320 container, 96 x 64 artboard: scale 5, backing store of exactly 480 x 320.
    expect(player.scale).toBe(5);
    expect([canvas.width, canvas.height]).toEqual([480, 320]);
    expect(canvas.gl!.draws.length).toBeGreaterThan(0);
    expect(player.playing).toBe(true);
    player.destroy();
  });

  it("mounts a precompiled bundle (bytes) the same way, with dev mode off, and never imports the compiler", async () => {
    const r = compileSource(hudSource, { scripts: hudScripts });
    if (!r.ok) throw new Error("compile");
    const bytes = encodeBundle(r.bundle);
    resetChunks();
    const t = testPage();
    const player = await start(t, bytes as never);
    expect(player.scene.dev).toBe(false);
    expect(player.artboard).toBe("Hud");
    player.destroy();
    const source = await start(testPage(), hudSource);
    expect(source.scene.dev).toBe(true);
    source.destroy();
  });

  it("mounts on a canvas you made, uses its parent as the container, and leaves it in the page on destroy", async () => {
    const t = testPage();
    const canvas = new TestCanvas(t.doc);
    t.container.append(canvas as never);
    const r = await tryMount(canvas.element, MENU, t.options({ backend: "canvas2d" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.player.canvas).toBe(canvas.element);
    expect(t.canvases).toHaveLength(0);
    r.player.destroy();
    expect(canvas.removed).toBe(false);
  });

  it("chooses the artboard by name, and reports an unknown one with the names that exist", async () => {
    const t = testPage();
    const two = `${MENU}artboard B 32x16 bg=k { rect r at 0,0 size 4x4 fill=w }\n`;
    const b = await start(t, two, { artboard: "B" });
    expect(b.artboard).toBe("B");
    expect(b.scene.width).toBe(32);
    b.destroy();
    const r = await tryMount(t.container.element, two, t.options({ artboard: "Nope" }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.diagnostics[0]).toMatchObject({ code: "runtime/unknown-artboard" });
      expect(r.diagnostics[0]!.hint).toContain("A, B");
    }
  });

  it("tryMount resolves to diagnostics and mount() throws a MountError that carries them", async () => {
    const t = testPage();
    const bad = await tryMount(t.container.element, "griddle 1\nartboard A 4x4 {\n  rect r at 0,0 size 2x2 fill=q\n}\n", t.options());
    expect(bad.ok).toBe(false);
    const notABundle = new Uint8Array([0x47, 0x52, 0x44, 0x42, 9, 1, 0, 0]);
    await expect(mount(t.container.element, notABundle, t.options())).rejects.toBeInstanceOf(MountError);
    try {
      await mount(t.container.element, notABundle, t.options());
    } catch (e) {
      expect((e as MountError).diagnostics[0]!.code).toBe("runtime/bundle-format");
    }
    expect(t.canvases).toHaveLength(0);
  });

  it("a backend that cannot start is a diagnostic, and nothing is left behind", async () => {
    const t = testPage();
    t.host.createBackend = () => {
      throw new Error("no context for you");
    };
    const r = await tryMount(t.container.element, MENU, t.options());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostics[0]).toMatchObject({ code: "runtime/mount-failed" });
    expect(t.container.children).toHaveLength(0);
    expect(t.observers.size).toBe(0);
  });

  it("falls back to Canvas2D when WebGL2 is not there, and honors a forced backend", async () => {
    const none = testPage({ webgl2: false });
    const a = await start(none);
    expect(a.kind).toBe("canvas2d");
    a.destroy();
    const t = testPage();
    const b = await start(t, MENU, { backend: "canvas2d" });
    expect(b.kind).toBe("canvas2d");
    b.destroy();
  });

  it("a script that is not provided is a warning, and its components are unknown instead of the mount failing", async () => {
    const t = testPage();
    const r = await tryMount(t.container.element, hudSource, t.options({ scripts: {} }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.player.diagnostics.filter((d) => d.code === "core/unknown-component").length).toBeGreaterThan(0);
      r.player.destroy();
    }
    // `importScript` supplies them instead: for source text the compiler needs them to know the components' fields.
    const t2 = testPage();
    const r2 = await tryMount(t2.container.element, hudSource, t2.options({ importScript: async (s) => hudScripts[s]! }));
    expect(r2.ok && r2.player.diagnostics.filter((d) => d.code === "core/unknown-component")).toEqual([]);
    if (r2.ok) r2.player.destroy();
  });

  it("starts paused with autoplay: false, after drawing the first frame", async () => {
    const t = testPage();
    const player = await start(t, MENU, { autoplay: false });
    expect(player.playing).toBe(false);
    expect(t.loop.scheduled).toBe(false);
    expect(t.canvases[0]!.gl!.draws.length).toBeGreaterThan(0);
    player.play();
    expect(t.loop.scheduled).toBe(true);
    player.destroy();
  });

  it("starting data is already in the first frame, even for a player that never ran a frame", async () => {
    const t = testPage();
    const player = await start(t, hudSource, { autoplay: false, data: { player: { hp: "40", name: "HI" } } });
    expect(player.data("Player").hp).toBe(40);
    const fill = player.scene.find("hp_fill")!;
    expect(player.scene.pvalue[fill.slot]).toBeCloseTo(0.4);
    expect(player.scene.find("message")!.text).toBe("HI");
    expect(t.container.byRole("progressbar")[0]!.attr("aria-valuenow")).toBe("40");
    player.destroy();
  });

  it("a mount cancelled by its AbortSignal releases everything and reports it", async () => {
    const t = testPage();
    const abort = new AbortController();
    const pending = tryMount(t.container.element, hudSource, t.options({ scripts: hudScripts, signal: abort.signal }));
    abort.abort();
    const r = await pending;
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostics[0]!.code).toBe("runtime/aborted");
    expect(t.container.children).toHaveLength(0);
    expect(t.canvases).toHaveLength(0);
  });
});

describe("the player API (task 4, R2)", () => {
  it("data(): a typed handle on the view model; writes clamp, bind and are seen by the scene", async () => {
    const t = testPage();
    const player = await hud(t);
    const p = player.data("Player") as { hp: number; score: number; name: string };
    expect(p.hp).toBe(72);
    p.hp = 150;
    expect(p.hp).toBe(100);
    p.hp = 40;
    t.loop.run(3);
    const fill = player.scene.find("hp_fill")!;
    expect(player.scene.pvalue[fill.slot]).toBeCloseTo(0.4);
    expect(() => player.data("Nope")).toThrow(RangeError);
    expect(() => player.data("Nope")).toThrow(/Player/);
    player.destroy();
  });

  it("setData: names ignore case, - and _; strings are read by the property's type; unknown names are reported", async () => {
    const t = testPage();
    const player = await hud(t);
    player.setData({ player: { hp: "33", score: 5 } });
    expect(player.data("Player").hp).toBe(33);
    expect(player.data("Player").score).toBe(5);
    const states: string[] = [];
    player.on("state", (e) => states.push(e.state));
    player.setData({ PLAYER: { "is-hurt": "" } });
    t.loop.run(2);
    expect(states).toContain("hurt");
    player.setData({ nothing: { x: 1 }, Player: { nope: 1 } });
    expect(player.diagnostics.filter((d) => d.code === "runtime/unknown-data")).toHaveLength(2);
    player.destroy();
  });

  it("fire(): fires a trigger that the machine takes; anything else is a warning", async () => {
    const t = testPage();
    const player = await hud(t);
    const seen: { machine: string; state: string }[] = [];
    player.on("state", (e) => seen.push(e));
    t.loop.run(2);
    expect(player.fire("Player.isHurt")).toBe(true);
    t.loop.run(2);
    expect(seen).toContainEqual({ machine: "Hud_Logic", state: "hurt" });
    expect(player.fire("Player.hp")).toBe(false);
    expect(player.fire("Nope.x")).toBe(false);
    expect(player.fire("nodot")).toBe(false);
    expect(player.diagnostics.filter((d) => d.code === "core/unknown-path")).toHaveLength(3);
    player.destroy();
  });

  it("on('state') follows data: low hp enters the low state; on() returns its own unsubscribe", async () => {
    const t = testPage();
    const player = await hud(t);
    const seen: string[] = [];
    const stop = player.on("state", (e) => seen.push(e.state));
    player.data("Player").hp = 10;
    t.loop.run(3);
    expect(seen).toEqual(["low"]);
    stop();
    player.data("Player").hp = 90;
    t.loop.run(3);
    expect(seen).toEqual(["low"]);
    player.destroy();
  });

  it("on('event') receives what scripts emit with scene.emit; on('diagnostic') what the engine reports", async () => {
    const t = testPage();
    const player = await start(t);
    const events: [string, unknown][] = [];
    const problems: string[] = [];
    player.on("event", (n, p) => events.push([n, p]));
    player.on("diagnostic", (d) => problems.push(d.code));
    player.scene.emit("level-complete", { score: 3 });
    player.fire("Menu.nope");
    expect(events).toEqual([["level-complete", { score: 3 }]]);
    expect(problems).toEqual(["core/unknown-path"]);
    player.destroy();
  });

  it("redraw draws the current state again without advancing time, and applies pending field edits", async () => {
    const t = testPage();
    const player = await start(t);
    t.loop.run(3);
    player.pause();
    const frames = player.scene.time.frame;
    const now = player.scene.time.now;
    const draws = t.canvases[0]!.gl!.draws.length;
    player.scene.find("start_btn")!.x = 20;
    player.redraw();
    expect(player.scene.time.frame).toBe(frames);
    expect(player.scene.time.now).toBe(now);
    expect(t.canvases[0]!.gl!.draws.length).toBe(draws + 1);
    expect(player.playing).toBe(false);
    player.destroy();
    expect(() => player.redraw()).not.toThrow();
  });

  it("present draws the nodes as they are, without evaluating machines or timelines, so a scrubbed pose stays", async () => {
    const t = testPage();
    const player = await start(t);
    t.loop.run(3);
    player.pause();
    const frames = player.scene.time.frame;
    const draws = t.canvases[0]!.gl!.draws.length;
    const node = player.scene.find("start_btn")!;
    node.x = 33;
    player.present();
    expect(node.x).toBe(33);
    expect(player.scene.time.frame).toBe(frames);
    expect(t.canvases[0]!.gl!.draws.length).toBe(draws + 1);
    player.destroy();
    expect(() => player.present()).not.toThrow();
  });

  it("play, pause and step: the loop starts and stops, and step advances exactly one fixed step and draws it", async () => {
    const t = testPage();
    const player = await start(t);
    t.loop.run(5);
    const frames = player.scene.time.frame;
    expect(frames).toBe(5);
    player.pause();
    expect(player.playing).toBe(false);
    expect(t.loop.scheduled).toBe(false);
    const draws = t.canvases[0]!.gl!.draws.length;
    const now = player.scene.time.now;
    player.step();
    expect(player.scene.time.frame).toBe(frames + 1);
    expect(player.scene.time.now - now).toBeCloseTo(1000 / 60, 5);
    expect(t.canvases[0]!.gl!.draws.length).toBe(draws + 1);
    expect(player.playing).toBe(false);
    player.play();
    t.loop.run(2);
    expect(player.scene.time.frame).toBe(frames + 3);
    player.step();
    expect(player.playing).toBe(false);
    player.destroy();
  });

  it("the page being hidden stops the loop, and coming back does not turn the hidden time into one huge step", async () => {
    const t = testPage();
    const player = await start(t);
    t.loop.run(2);
    t.setHidden(true);
    expect(t.loop.scheduled).toBe(false);
    expect(player.playing).toBe(false);
    t.loop.time += 60_000;
    t.setHidden(false);
    expect(player.playing).toBe(true);
    const before = player.scene.time.now;
    t.loop.frame(16);
    expect(player.scene.time.now - before).toBeCloseTo(16, 3);
    player.destroy();
  });

  it("destroy(): releases the GPU objects, the observers, the input listeners, the mirror, the canvas and the physics world", async () => {
    const t = testPage();
    const player = await hud(t);
    t.loop.run(3);
    const gl = t.canvases[0]!.gl!;
    expect(gl.liveCount("texture")).toBeGreaterThan(0);
    expect(t.observers.size).toBe(1);
    expect(t.inputs[0]!.live).toBeGreaterThan(0);
    expect(t.container.children.length).toBeGreaterThan(1);
    const world = worldOf(player.scene)!;
    const dispose = vi.spyOn(world, "dispose");
    player.destroy();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(gl.liveCount("texture")).toBe(0);
    expect(gl.liveCount("program")).toBe(0);
    expect(gl.liveCount("buffer")).toBe(0);
    expect(gl.liveCount("framebuffer")).toBe(0);
    expect(gl.extensionLoses).toBe(1);
    expect(t.observers.size).toBe(0);
    expect(t.inputs.every((i) => i.live === 0)).toBe(true);
    expect(t.page.listenerCount()).toBe(0);
    expect(t.container.children).toHaveLength(0);
    expect(t.loop.scheduled).toBe(false);
    expect(t.canvases[0]!.removed).toBe(true);
    // Idempotent, and a destroyed player ignores the controls.
    player.destroy();
    player.play();
    player.step();
    expect(t.loop.scheduled).toBe(false);
  });

  it("a canvas that a previous player gave back to the browser is reported, not drawn on", async () => {
    const t = testPage();
    const canvas = new TestCanvas(t.doc);
    t.container.append(canvas as never);
    (canvas.getContext("webgl2") as { lost: boolean }).lost = true;
    const r = await tryMount(canvas.element, MENU, t.options());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostics[0]!.code).toBe("runtime/canvas-reused");
  });

  it("settings is the accessibility settings store, or null when the layer is off", async () => {
    const t = testPage();
    const on = await start(t);
    expect(on.settings).not.toBeNull();
    expect(on.settings!.gameSpeed).toBe(1);
    on.settings!.gameSpeed = 0.5;
    expect(on.scene.time.scale).toBe(0.5);
    expect(t.storage.data.get("griddle:A:settings")).toBeDefined();
    on.destroy();
    const t2 = testPage();
    const off = await start(t2, MENU, { a11y: false });
    expect(off.settings).toBeNull();
    // Nothing of the layer is on the page: no mirror, and the canvas is still keyboard-focusable.
    expect(t2.container.children).toHaveLength(1);
    expect(t2.canvases[0]!.tabIndex).toBe(0);
    expect(off.scene.nodeInputs).toBeNull();
    off.destroy();
  });
});

describe("node inputs reach the state machines (the gap left by a11y-runtime)", () => {

  it("hover on the mirror element enters `glow` on the next frame and leaving goes back to idle", async () => {
    const t = testPage();
    const player = await start(t);
    const seen: string[] = [];
    player.on("state", (e) => seen.push(e.state));
    t.loop.run(2);
    expect(seen).toEqual([]);
    const start_btn = buttonOf(t, "Start");
    expect(start_btn).toBeDefined();
    start_btn.fire("pointerenter");
    t.loop.run(1);
    expect(seen).toEqual(["glow"]);
    // While in `glow` the timeline plays: position keys are offsets, so the node moved from x 4 by 10.
    expect(player.scene.px[player.scene.find("start_btn")!.slot]).toBe(14);
    start_btn.fire("pointerleave");
    t.loop.run(1);
    expect(seen).toEqual(["glow", "idle"]);
    expect(player.scene.px[player.scene.find("start_btn")!.slot]).toBe(4);
    player.destroy();
  });

  it("another node's hover changes nothing", async () => {
    const t = testPage();
    const player = await start(t);
    const seen: string[] = [];
    player.on("state", (e) => seen.push(e.state));
    buttonOf(t, "Other").fire("pointerenter");
    t.loop.run(3);
    expect(seen).toEqual([]);
    player.destroy();
  });

  it("a keyboard or assistive-technology activation is `pressed` for a whole frame, so the machine sees it", async () => {
    const t = testPage();
    const player = await start(t);
    const seen: string[] = [];
    const activated: string[] = [];
    player.on("state", (e) => seen.push(e.state));
    player.on("activate", (id) => activated.push(id));
    t.loop.run(1);
    buttonOf(t, "Start").fire("click", { detail: 0 });
    t.loop.run(2);
    expect(activated).toEqual(["start_btn"]);
    // `pressed` is declared before `hovered`, so it wins; then `down -> idle after end`.
    expect(seen[0]).toBe("down");
    expect(seen).toContain("idle");
    player.destroy();
  });

  it("the store is the one the a11y layer writes: pointer and activation are indistinguishable to the machine", async () => {
    const t = testPage();
    const player = await start(t);
    const inputs = player.scene.nodeInputs as NodeInputs;
    const slot = player.scene.find("start_btn")!.slot;
    const seen: string[] = [];
    player.on("state", (e) => seen.push(e.state));
    inputs.enter(slot);
    t.loop.run(1);
    inputs.leave(slot);
    t.loop.run(1);
    expect(seen).toEqual(["glow", "idle"]);
    player.destroy();
  });
});

describe("input", () => {
  const key = (type: string, code: string): Event => Object.assign(new Event(type), { code });
  const move = (x: number, y: number): Event => Object.assign(new Event("pointermove"), { clientX: x, clientY: y });

  it("keyboard events on the canvas drive the scene input, and are released with the player", async () => {
    const t = testPage();
    const player = await start(t);
    const canvas = t.canvases[0]!;
    canvas.dispatchEvent(key("keydown", "ArrowRight"));
    t.loop.run(1);
    expect(player.scene.input.axis("x")).toBe(1);
    canvas.dispatchEvent(key("keyup", "ArrowRight"));
    t.loop.run(1);
    expect(player.scene.input.axis("x")).toBe(0);
    player.destroy();
    canvas.dispatchEvent(key("keydown", "ArrowRight"));
    expect(t.inputs.every((i) => i.live === 0)).toBe(true);
  });

  it("input: false listens to nothing and does not make the canvas focusable", async () => {
    const t = testPage();
    const player = await start(t, MENU, { input: false, a11y: false });
    expect(t.inputs).toHaveLength(0);
    expect(t.canvases[0]!.tabIndex).toBe(-1);
    player.destroy();
  });

  it("the pointer is mapped through the canvas box and the whole-scale layout to artboard pixels", async () => {
    const t = testPage({ width: 500, height: 400 });
    const player = await start(t, MENU, { fit: "contain" });
    // 500 x 400 canvas, scale 5: the 480 x 320 artboard sits at (10, 40).
    t.canvases[0]!.dispatchEvent(move(110, 100));
    expect(player.scene.input.pointer).toMatchObject({ x: 20, y: 12 });
    player.destroy();
    const t2 = testPage();
    const integer = await start(t2);
    t2.canvases[0]!.dispatchEvent(move(100, 60));
    expect(integer.scene.input.pointer).toMatchObject({ x: 20, y: 12 });
    integer.destroy();
  });
});

describe("shared caches (task 5, R2.3)", () => {
  it("players on one page load each chunk once: the fx component, the physics loader and Rapier", async () => {
    resetChunks();
    const a = await hud(testPage());
    const afterFirst = chunksRequested();
    const b = await hud(testPage());
    const c = await hud(testPage());
    expect(chunksRequested()).toBe(afterFirst);
    // The first player needed: HitFlash, ParticleBurst, ... (one per component in use), fx state, physics, each physics component, a11y.
    expect(afterFirst).toBeGreaterThan(10);
    for (const p of [a, b, c]) p.destroy();
  });

  it("a scene with one fx component imports that one and not the others; a scene without physics never asks for the physics chunk", async () => {
    resetChunks();
    const src = `griddle 1
palette p { . transparent
  k #000000 }
artboard A 16x16 bg=k { rect r at 0,0 size 2x2 fill=k { Scanlines { } } }
`;
    const t = testPage();
    const compiled = compileSource(src);
    if (!compiled.ok) throw new Error("compile");
    resetChunks();
    const player = await start(t, compiled.bundle);
    // Scanlines, the fx state and a11y. No HitFlash, no physics, and no compiler (the input is a bundle).
    expect(chunksRequested()).toBe(3);
    player.destroy();
  });

  it("Rapier is loaded once for any number of players, through the loader you give (hosting the wasm yourself)", async () => {
    const real = await import("@griddle/physics");
    const rapier = await real.ensurePhysics();
    real.resetPhysicsLoader();
    const loader = vi.fn(async () => rapier);
    const players: Player[] = [];
    for (let i = 0; i < 3; i++) players.push(await hud(testPage(), { physics: { loader } }));
    expect(loader).toHaveBeenCalledTimes(1);
    for (const p of players) p.destroy();
    real.resetPhysicsLoader();
  });

  it("a failed chunk load is a diagnostic, the scene runs without that component, and the next player tries again", async () => {
    resetChunks();
    const t = testPage();
    const real = await import("./chunks");
    const original = real.FX_CHUNKS["Scanlines"]!;
    let fail = true;
    (real.FX_CHUNKS as Record<string, () => Promise<Record<string, unknown>>>)["Scanlines"] = async () => {
      if (fail) throw new Error("offline");
      return original();
    };
    const src = `griddle 1
palette p { . transparent
  k #000000 }
artboard A 16x16 bg=k { rect r at 0,0 size 2x2 fill=k { Scanlines { } } }
`;
    const first = await start(t, src);
    expect(first.diagnostics.map((d) => d.code)).toContain("runtime/chunk-failed");
    expect(first.diagnostics.map((d) => d.code)).toContain("core/unknown-component");
    first.destroy();
    fail = false;
    const second = await start(testPage(), src);
    expect(second.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    second.destroy();
    (real.FX_CHUNKS as Record<string, unknown>)["Scanlines"] = original;
  });
});

describe("sizing (task 6, R3)", () => {
  it("fit integer (the default): re-evaluated when the container changes, and always a whole scale", async () => {
    const t = testPage();
    const player = await start(t);
    const canvas = t.canvases[0]!;
    expect(player.scale).toBe(5);
    t.resize(300, 200);
    expect(player.scale).toBe(3);
    expect([canvas.width, canvas.height]).toEqual([288, 192]);
    t.resize(100, 100);
    expect(player.scale).toBe(1);
    t.resize(960, 640);
    expect(player.scale).toBe(10);
    expect(canvas.style.width).toBe("960px");
    player.destroy();
  });

  it("fit contain: the canvas fills the container and the artboard is centered at the whole scale", async () => {
    const t = testPage({ width: 500, height: 400 });
    const player = await start(t, MENU, { fit: "contain" });
    const canvas = t.canvases[0]!;
    expect(player.scale).toBe(5);
    expect([canvas.width, canvas.height]).toEqual([500, 400]);
    player.destroy();
  });

  it("fit fixed: the scale you ask for", async () => {
    const t = testPage({ width: 1000, height: 1000 });
    const player = await start(t, MENU, { fit: "fixed", scale: 3 });
    expect(player.scale).toBe(3);
    expect(t.canvases[0]!.width).toBe(288);
    player.destroy();
  });

  it("fractional DPR: the backing store is the artboard times the scale in device pixels, and the CSS size is that over the ratio", async () => {
    const t = testPage({ width: 400, height: 300 });
    t.dpr.value = 1.25;
    const player = await start(t);
    const canvas = t.canvases[0]!;
    expect(player.scale).toBe(5);
    expect([canvas.width, canvas.height]).toEqual([480, 320]);
    expect(canvas.style.width).toBe("384px");
    expect(canvas.style.height).toBe("256px");
    // The zoom changes: the same observer path re-evaluates it.
    t.dpr.value = 2;
    t.resize();
    expect(player.scale).toBe(8);
    expect([canvas.width, canvas.height]).toEqual([768, 512]);
    expect(canvas.style.width).toBe("384px");
    player.destroy();
  });

  it("nothing is resized (and so nothing is cleared) when the box did not change", async () => {
    const t = testPage();
    const player = await start(t);
    const canvas = t.canvases[0]!;
    let sets = 0;
    let w = canvas.width;
    Object.defineProperty(canvas, "width", { get: () => w, set: (v: number) => { sets++; w = v; } });
    t.resize();
    t.resize();
    expect(sets).toBe(0);
    player.destroy();
  });

  it("a paused player redraws after a resize (resizing clears the canvas)", async () => {
    const t = testPage();
    const player = await start(t, MENU, { autoplay: false });
    const gl = t.canvases[0]!.gl!;
    const before = gl.draws.length;
    t.resize(300, 200);
    expect(gl.draws.length).toBe(before + 1);
    player.destroy();
  });

  it("the accessibility mirror is told the layout", async () => {
    const t = testPage();
    const player = await start(t);
    t.loop.run(1);
    const btn = t.container.byRole("button")[0]!;
    expect(btn.style.width).toBe("150px");
    t.resize(960, 640);
    t.loop.run(1);
    expect(btn.style.width).toBe("300px");
    player.destroy();
    // A paused player moves the mirror at once: there is no next frame to do it.
    const t2 = testPage();
    const paused = await start(t2, MENU, { autoplay: false });
    const b2 = t2.container.byRole("button")[0]!;
    t2.resize(960, 640);
    expect(b2.style.width).toBe("300px");
    paused.destroy();
  });
});

describe("context loss", () => {
  it("a context that comes back is nothing to do; one that does not is replaced by a Canvas2D canvas after the grace period", async () => {
    const t = testPage();
    const player = await start(t);
    const first = t.canvases[0]!;
    const gl = first.gl!;
    gl.loseContext();
    expect(t.timers.pending.size).toBe(1);
    gl.restoreContext();
    expect(t.timers.pending.size).toBe(0);
    expect(player.kind).toBe("webgl2");

    gl.loseContext();
    expect(CONTEXT_GRACE_MS).toBeGreaterThan(0);
    t.timers.fire();
    expect(player.kind).toBe("canvas2d");
    expect(player.canvas).not.toBe(first.element);
    expect(t.canvases).toHaveLength(2);
    expect(first.removed).toBe(true);
    expect(t.container.children).toContain(t.canvases[1]);
    expect(player.diagnostics.map((d) => d.code)).toContain("runtime/context-lost");
    t.loop.run(2);
    expect(player.scene.time.frame).toBeGreaterThan(0);
    // Accessibility moved with it, and the settings object is the same.
    expect(t.container.byRole("button").length).toBe(2);
    player.destroy();
    expect(t.canvases[1]!.removed).toBe(true);
  });
});

describe("leaks (task 9, design: 100 mount/destroy cycles)", () => {
  it("100 cycles leave no canvas, listener, observer, timer, GPU object or DOM node behind", async () => {
    const t = testPage();
    for (let i = 0; i < 100; i++) {
      const player = await start(t);
      t.loop.run(2);
      if (i % 10 === 0) buttonOf(t, "Start").fire("pointerenter");
      t.loop.run(1);
      player.destroy();
    }
    expect(t.canvases).toHaveLength(100);
    expect(t.canvases.every((c) => c.removed)).toBe(true);
    expect(t.canvases.every((c) => c.gl!.live.size === 0)).toBe(true);
    expect(t.canvases.every((c) => c.gl!.extensionLoses === 1)).toBe(true);
    expect(t.container.children).toHaveLength(0);
    expect(t.observers.size).toBe(0);
    expect(t.inputs.every((i) => i.live === 0)).toBe(true);
    expect(t.timers.pending.size).toBe(0);
    expect(t.loop.scheduled).toBe(false);
    expect(t.page.listenerCount()).toBe(0);

  }, 60_000);

  it("physics worlds are freed too: 8 cycles of the reference HUD dispose 8 worlds", async () => {
    const t = testPage();
    let disposed = 0;
    for (let i = 0; i < 8; i++) {
      const player = await hud(t);
      t.loop.run(3);
      const world = worldOf(player.scene)!;
      const original = world.dispose.bind(world);
      world.dispose = () => {
        disposed++;
        original();
      };
      player.destroy();
    }
    expect(disposed).toBe(8);
    expect(t.container.children).toHaveLength(0);
  }, 60_000);
});
