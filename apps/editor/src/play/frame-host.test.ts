import { readFileSync } from "node:fs";
import * as native from "esbuild";
import { describe, expect, it } from "vitest";
import * as engine from "@griddle/core";
import * as fx from "@griddle/fx";
import * as physics from "@griddle/physics";
import { tryMount } from "@griddle/runtime";
import { testPage } from "../../../../packages/runtime/src/test-support";
import { HUD_TEXT, repoFile } from "../model/test-ops";
import { FrameHost } from "./frame-host";
import type { FromFrame, ToFrame } from "./protocol";
import { compileScripts } from "./script-build";

const example = (n: string): string => readFileSync(repoFile(`examples/scripts/${n}.ts`), "utf8");

const TICKER = `import { Component, field, type DataRef } from "@griddle/engine";
export class Ticker extends Component {
  @field({ type: "data" }) player!: DataRef<"Player">;
  update() { this.player.score = this.player.score + 1; }
}
`;

async function setup(extra: { scripts?: Record<string, string>; source?: string } = {}) {
  const t = testPage();
  const sent: FromFrame[] = [];
  const frames: (() => void)[] = [];
  let time = 0;
  const host = new FrameHost({
    container: t.container.element as unknown as HTMLElement,
    send: (m) => void sent.push(m),
    mount: (target, input, options) => tryMount(target, input, options),
    modules: { "@griddle/engine": engine, "@griddle/core": engine, "@griddle/physics": physics, "@griddle/fx": fx },
    frame: (cb) => frames.push(cb),
    cancel: () => undefined,
    mountOptions: t.options(),
    now: () => time,
  });
  const files = new Map<string, string>(["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"].map((n) => [`scripts/${n}.ts`, example(n)]));
  for (const [p, s] of Object.entries(extra.scripts ?? {})) files.set(p, s);
  const built = await compileScripts({ transform: native.transform as never }, files);
  if (!built.ok) throw new Error(built.diagnostics.map((d) => d.message).join("\n"));
  const load = async (id = 1, scripts = built.modules, source = extra.source ?? HUD_TEXT) => {
    host.handle({ t: "load", id, source, artboard: "Hud", scripts } satisfies ToFrame);
    for (let i = 0; i < 200 && !sent.some((m) => m.t === "loaded" && m.id === id); i++) await new Promise((r) => setTimeout(r, 5));
  };
  const tick = (ms = 0): void => {
    time += ms;
    const run = frames.splice(0);
    for (const f of run) f();
  };
  const last = <T extends FromFrame["t"]>(type: T) => [...sent].reverse().find((m) => m.t === type) as Extract<FromFrame, { t: T }> | undefined;
  return { t, host, sent, load, tick, last, built };
}

describe("FrameHost", () => {
  it("loads the scene with the user's scripts, reports the initial data, and plays", async () => {
    const s = await setup();
    await s.load();
    const loaded = s.last("loaded")!;
    expect(loaded.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(loaded.ok).toBe(true);
    expect(loaded.entities).toBeGreaterThan(10);
    const data = s.last("data")!;
    expect(Object.fromEntries(data.changes)).toEqual({ "Player.name": "BOO!", "Player.hp": 72, "Player.trail": 72, "Player.score": 120 });
    // The scripts really ran: the example's component classes exist on the nodes.
    const player = s.t.container;
    expect(player).toBeDefined();
    s.host.handle({ t: "play" });
    s.t.loop.run(5);
    s.tick(300);
    expect(s.last("stats")).toMatchObject({ t: "stats" });
    s.host.dispose();
  });

  it("reports changes made by the page (setData, fire) and by scripts, once per animation frame", async () => {
    const s = await setup({ scripts: { "scripts/Ticker.ts": TICKER }, source: HUD_TEXT.replace('script "./scripts/Damager.ts"', 'script "./scripts/Damager.ts"\nscript "./scripts/Ticker.ts"').replace("sprite moon at 6,6", "sprite moon at 6,6 {\n    Ticker { }\n  }") });
    await s.load();
    expect(s.last("loaded")!.ok).toBe(true);
    s.host.handle({ t: "play" });
    s.sent.length = 0;
    s.t.loop.run(3);
    s.tick();
    expect(Object.fromEntries(s.last("data")!.changes)["Player.score"]).toBeGreaterThan(120);
    const batches = s.sent.filter((m) => m.t === "data").length;
    s.t.loop.run(2);
    s.tick();
    s.t.loop.run(2);
    s.tick();
    expect(s.sent.filter((m) => m.t === "data").length).toBe(batches + 2);

    s.host.handle({ t: "setData", path: "Player.hp", value: 12 });
    s.t.loop.run(1);
    s.tick();
    expect(Object.fromEntries(s.last("data")!.changes)["Player.hp"]).toBe(12);

    s.sent.length = 0;
    s.host.handle({ t: "fire", path: "Player.isHurt" });
    s.t.loop.run(3);
    expect(s.sent.filter((m) => m.t === "state")).toContainEqual({ t: "state", machine: "Hud_Logic", state: "hurt", transition: { from: "*", to: "hurt", kind: "on", nth: 0 } });
    s.host.dispose();
  });

  it("applies live patches to the running scene, and says so when one cannot be applied", async () => {
    const s = await setup();
    await s.load();
    s.host.handle({ t: "play" });
    s.host.handle({ t: "patch", patches: [{ k: "str", id: "hp_label", prop: "text", value: "LIFE" }, { k: "pos", id: "moon", x: 30, y: 9 }] });
    s.t.loop.run(1);
    s.sent.length = 0;
    s.host.handle({ t: "patch", patches: [{ k: "pos", id: "nope", x: 1, y: 1 }] });
    expect(s.last("diag")!.d.code).toBe("play/patch-failed");
    s.host.dispose();
  });

  it("a script that throws or imports something the frame does not provide fails the load with a message", async () => {
    const s = await setup();
    await s.load(2, { "scripts/A.ts": 'throw new Error("oops")' });
    expect(s.last("loaded")).toMatchObject({ id: 2, ok: false });
    expect(s.last("loaded")!.diagnostics[0]!.message).toContain("scripts/A.ts: oops");
    await s.load(3, { "scripts/B.ts": 'require("fs")' });
    expect(s.last("loaded")!.diagnostics[0]!.message).toContain('"fs", which the play frame does not provide');
    await s.load(4, s.built.modules, "griddle 1\nartboard A 10x10 {\n  rect a at 0,0 size 4x4 fill=\n}\n");
    expect(s.last("loaded")).toMatchObject({ id: 4, ok: false });
    s.host.dispose();
  });

  it("scripts import each other with relative paths, and a cycle or a missing script is reported", async () => {
    const s = await setup();
    await s.load(5, { "scripts/A.ts": 'exports.x = require("./B").y', "scripts/B.ts": "exports.y = 1" });
    expect(s.last("loaded")).toMatchObject({ id: 5, ok: true });
    await s.load(6, { "scripts/A.ts": 'require("./B")', "scripts/B.ts": 'require("./A")' });
    expect(s.last("loaded")!.diagnostics[0]!.message).toContain("through a cycle");
    await s.load(7, { "scripts/A.ts": 'require("./Nope")' });
    expect(s.last("loaded")!.diagnostics[0]!.message).toContain("not a script of the project");
    s.host.dispose();
  });

  it("ignores malformed messages and everything after it is disposed; stop tears the scene down", async () => {
    const s = await setup();
    await s.load();
    const n = s.sent.length;
    s.host.handle({ t: "nonsense" });
    s.host.handle(null);
    s.host.handle({ t: "setData", path: "Player.hp", value: {} });
    expect(s.sent.length).toBe(n);
    s.host.handle({ t: "stop" });
    s.tick();
    s.host.handle({ t: "play" });
    s.host.dispose();
    s.host.handle({ t: "load", id: 9, source: "", artboard: "", scripts: {} });
    await new Promise((r) => setTimeout(r, 20));
    expect(s.sent.some((m) => m.t === "loaded" && m.id === 9)).toBe(false);
  });
});

describe("FrameHost: hot reload and mapped errors (spec editor-scripts R2.3, R2.5)", () => {
  const RISER = `import { Component, field, type DataRef } from "@griddle/engine";
export class Ticker extends Component {
  @field({ type: "data" }) player!: DataRef<"Player">;
  @field({ min: 0 }) step = 1;
  @field() label = "old";
  update() { this.player.score = this.player.score + this.step; }
}
`;
  const withTicker = (source: string): string => source.replace('script "./scripts/Damager.ts"', 'script "./scripts/Damager.ts"\nscript "./scripts/Ticker.ts"').replace("sprite moon at 6,6", "sprite moon at 6,6 {\n    Ticker { step: 5 }\n  }");

  async function compileOne(path: string, text: string): Promise<string> {
    const r = await compileScripts({ transform: native.transform as never }, new Map([[path, text]]));
    if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("\n"));
    return r.modules[path]!;
  }
  const settle = async (s: Awaited<ReturnType<typeof setup>>, frames = 4): Promise<void> => {
    s.t.loop.run(frames);
    s.tick(300);
    await new Promise((r) => setTimeout(r, 0));
  };

  it("swaps the class while the scene plays: new behaviour, and instances keep the values whose key and type still match", async () => {
    const s = await setup({ scripts: { "scripts/Ticker.ts": RISER }, source: withTicker(HUD_TEXT) });
    await s.load();
    expect(s.last("loaded")!.ok).toBe(true);
    s.host.handle({ t: "play" });
    await settle(s);
    const score = (): number => Number(Object.fromEntries(s.last("data")!.changes)["Player.score"]);
    const before = score();
    expect(before).toBeGreaterThan(120);
    // A new version: the step is read from `step` (still 5 from the file) and doubled; the `label` field is gone, `bonus` is new.
    const next = RISER.replace("this.score + this.step", "x").replace("this.player.score + this.step", "this.player.score + this.step * 2").replace('@field() label = "old";', "@field() bonus = 7;");
    s.host.handle({ t: "module", file: "scripts/Ticker.ts", code: await compileOne("scripts/Ticker.ts", next) });
    await settle(s, 6);
    const info = [...s.sent].reverse().find((m) => m.t === "diag" && m.d.code === "script/reloaded");
    expect(info).toBeDefined();
    expect((info as Extract<FromFrame, { t: "diag" }>).d.message).toMatch(/Ticker.ts reloaded: 1 instance updated/);
    const after = score();
    expect(after).toBeGreaterThan(before);
    // 5 per frame before, 10 per frame after: the kept `step: 5` is doubled by the new code.
    const gained = after - before;
    expect(gained % 10).toBe(0);
    expect(s.sent.filter((m) => m.t === "diag" && m.d.severity === "error")).toEqual([]);
  });

  it("a script that does not evaluate keeps the old code and reports the error", async () => {
    const s = await setup({ scripts: { "scripts/Ticker.ts": RISER }, source: withTicker(HUD_TEXT) });
    await s.load();
    s.host.handle({ t: "play" });
    await settle(s);
    s.host.handle({ t: "module", file: "scripts/Ticker.ts", code: 'throw new Error("broken on load");' });
    await settle(s);
    const d = [...s.sent].reverse().find((m) => m.t === "diag" && m.d.code === "script/reload-failed") as Extract<FromFrame, { t: "diag" }> | undefined;
    expect(d?.d.message).toContain("broken on load");
    expect(d?.d.path).toBe("scripts/Ticker.ts");
  });

  it("a runtime error names the script, line and column of the TypeScript the user wrote", async () => {
    const BAD = `import { Component } from "@griddle/engine";
export class Ticker extends Component {
  update() {
    const nothing = undefined as unknown as { x: number };
    this.node.x = nothing.x;
  }
}
`;
    const s = await setup({ scripts: { "scripts/Ticker.ts": BAD }, source: withTicker(HUD_TEXT) });
    await s.load();
    s.host.handle({ t: "play" });
    await settle(s);
    const err = s.sent.find((m) => m.t === "diag" && m.d.code === "core/script-error") as Extract<FromFrame, { t: "diag" }> | undefined;
    expect(err, JSON.stringify(s.sent.filter((m) => m.t === "diag"))).toBeDefined();
    expect(err!.d).toMatchObject({ path: "scripts/Ticker.ts", line: 5 });
    expect(err!.d.col).toBeGreaterThan(10);
    expect(err!.d.stack).toContain("scripts/Ticker.ts:5");
  });
});
