import { describe, expect, it } from "vitest";
import { liveMessage } from "../theme/announce";
import { hudEditor } from "../test-editor";
import { findNode } from "../model/tree";
import type { FromFrame, ToFrame, Transport } from "./protocol";
import type { BuildResult, ScriptBuilder } from "./script-build";

class FakeTransport implements Transport<ToFrame, FromFrame> {
  posted: ToFrame[] = [];
  listener: ((m: FromFrame) => void) | null = null;
  disposed = false;
  /** Called with each posted message, so the fake frame can answer. */
  onPost: (m: ToFrame) => void = () => undefined;
  post(m: ToFrame): void {
    this.posted.push(m);
    this.onPost(m);
  }
  listen(cb: (m: FromFrame) => void): () => void {
    this.listener = cb;
    return () => void (this.listener = null);
  }
  dispose(): void {
    this.disposed = true;
  }
  emit(m: FromFrame): void {
    this.listener?.(m);
  }
}

const OK: BuildResult = { ok: true, modules: { "scripts/PlayerController.ts": "exports.x=1" }, diagnostics: [] };

function setup(opts: { build?: BuildResult; answer?: boolean } = {}) {
  const h = hudEditor();
  const transport = new FakeTransport();
  const closed = { n: 0 };
  const built: Map<string, string>[] = [];
  const builder: ScriptBuilder = {
    build: async (scripts) => {
      built.push(new Map(scripts));
      return opts.build ?? OK;
    },
  };
  transport.onPost = (m) => {
    if (m.t === "load" && opts.answer !== false) queueMicrotask(() => transport.emit({ t: "loaded", id: m.id, ok: true, diagnostics: [], entities: 11 }));
  };
  h.editor.play.configure({ builder, openFrame: async () => transport, closeFrame: () => void closed.n++, loadTimeoutMs: 50 });
  const doc = h.project.activeDoc.value!;
  return { ...h, transport, closed, built, doc, play: h.editor.play };
}

const move = (x: number) => ({ t: "setProp" as const, node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec" as const, x, y: 42 } });

describe("PlaySession", () => {
  it("builds the scripts, loads the printed scene into the frame, and plays", async () => {
    const s = setup();
    expect(await s.play.start()).toBe(true);
    expect(s.play.state.value).toBe("playing");
    expect([...s.built[0]!.keys()].sort()).toEqual(["scripts/DamageTrail.ts", "scripts/Damager.ts", "scripts/Pickup.ts", "scripts/PlayerController.ts", "scripts/Spawner.ts"]);
    const load = s.transport.posted.find((m) => m.t === "load")!;
    expect(load).toMatchObject({ t: "load", artboard: "Hud", scripts: OK.ok ? OK.modules : {} });
    expect(load.t === "load" && load.source.includes("artboard Hud 96x64")).toBe(true);
    expect(s.transport.posted.at(-1)).toEqual({ t: "play" });
    expect(s.editor.live.active.value).toBe(true);
    expect(liveMessage.value.replace("\u200b", "")).toBe("Playing");
    s.play.stop();
    expect(s.play.state.value).toBe("stopped");
    expect(s.transport.posted.some((m) => m.t === "stop")).toBe(true);
    expect(s.transport.disposed).toBe(true);
    expect(s.closed.n).toBe(1);
    expect(s.editor.live.active.value).toBe(false);
  });

  it("shows what the scene does: data, machine states, diagnostics and frame cost; a script's data change reaches the panel", async () => {
    const s = setup();
    await s.play.start();
    s.transport.emit({ t: "data", changes: [["Player.hp", 12], ["Player.name", "OUCH"]] });
    expect(s.editor.live.values.value.get("Player.hp")).toBe(12);
    s.transport.emit({ t: "state", machine: "Hud_Logic", state: "low" });
    expect(s.editor.stats.value.state).toBe("Hud_Logic: low");
    expect(liveMessage.value.replace("\u200b", "")).toBe("Hud_Logic: low");
    s.transport.emit({ t: "stats", ms: 0.3, ents: 14 });
    expect(s.editor.stats.value).toMatchObject({ ms: 0.3, entities: 14 });
    s.transport.emit({ t: "diag", d: { severity: "error", code: "core/script-error", message: "x is undefined" } });
    expect(s.play.diagnostics.value.map((d) => d.message)).toEqual(["x is undefined"]);
    expect(liveMessage.value.replace("\u200b", "")).toBe("Error: x is undefined");
    for (let i = 0; i < 300; i++) s.transport.emit({ t: "diag", d: { severity: "warning", code: "w", message: "w" } });
    expect(s.play.diagnostics.value.length).toBe(200);
    s.play.stop();
    expect(s.editor.stats.value.state).toBe("");
  });

  it("edits made while playing are patched into the frame, structural ones are not, and Stop restores the document exactly", async () => {
    const s = setup();
    const before = s.doc.file.value;
    expect(s.doc.dirty.value).toBe(false);
    await s.play.start();
    s.transport.posted.length = 0;
    s.doc.run("Move", [move(30)]);
    s.doc.run("Tune", [{ t: "setField", at: { owner: "Hud", id: "main", index: 2 }, key: "strength", value: { t: "num", v: 0.7 } }]);
    expect(s.transport.posted).toEqual([
      { t: "patch", patches: [{ k: "pos", id: "ghost", x: 30, y: 42 }] },
      { t: "patch", patches: [{ k: "field", id: "main", type: "Scanlines", key: "strength", value: { t: "num", v: 0.7 } }] },
    ]);
    s.transport.posted.length = 0;
    s.doc.run("Delete", [{ t: "removeNode", node: { owner: "Hud", id: "moon" } }]);
    expect(s.transport.posted).toEqual([]);
    expect(liveMessage.value).toContain("Stop and play again");
    expect(s.play.hasChanges.value).toBe(true);
    expect(s.doc.dirty.value).toBe(true);
    s.play.stop();
    expect(s.doc.file.value).toEqual(before);
    expect(s.doc.dirty.value).toBe(false);
    expect(s.doc.history.canRedo.value).toBe(false);
    expect(s.doc.history.depth).toBe(0);
    expect(findNode(s.doc.file.value, { owner: "Hud", id: "ghost" })!.props.at).toEqual({ t: "vec", x: 10, y: 42 });
  });

  it("Stop keeps edits made before Play and only discards what was done while playing", async () => {
    const s = setup();
    s.doc.run("Move", [move(11)], { coalesce: "ghost" });
    const mid = s.doc.file.value;
    await s.play.start();
    s.doc.run("Move again", [move(12)], { coalesce: "ghost" });
    expect(s.doc.history.depth).toBe(2);
    s.play.stop();
    expect(s.doc.file.value).toEqual(mid);
    expect(s.doc.history.depth).toBe(1);
    expect(s.doc.dirty.value).toBe(true);
  });

  it("Keep changes copies the live view model values into the document and keeps the edits through Stop", async () => {
    const s = setup();
    await s.play.start();
    s.transport.emit({ t: "data", changes: [["Player.hp", 33], ["Player.name", "ZED"]] });
    s.doc.run("Move", [move(40)]);
    expect(s.play.keepChanges()).toBe(2);
    expect(s.play.hasChanges.value).toBe(false);
    s.doc.run("Move more", [move(50)]);
    s.play.stop();
    const text = s.doc.text();
    expect(text.includes("hp: number = 33 range 0..100")).toBe(true);
    expect(text.includes('name: text = "ZED"')).toBe(true);
    expect(findNode(s.doc.file.value, { owner: "Hud", id: "ghost" })!.props.at).toEqual({ t: "vec", x: 40, y: 42 });
  });

  it("Space toggles play, Escape stops, and the frame's Escape stops too; saving waits until the scene stops", async () => {
    const s = setup();
    s.editor.run("togglePlay");
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(s.play.state.value).toBe("playing");
    s.editor.run("save");
    expect(liveMessage.value).toContain("Stop playing first");
    s.editor.run("stop");
    expect(s.play.state.value).toBe("stopped");
    s.editor.run("stop");
    expect(s.play.state.value).toBe("stopped");
    await s.play.start();
    s.transport.emit({ t: "escape" });
    expect(s.play.state.value).toBe("stopped");
    s.editor.run("togglePlay");
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    s.editor.run("togglePlay");
    expect(s.play.state.value).toBe("stopped");
  });

  it("a script with errors never reaches the frame: the diagnostics are kept and the editor stays as it was", async () => {
    const s = setup({ build: { ok: false, diagnostics: [{ severity: "error", code: "script/syntax", message: "scripts/A.ts:3:5: Unexpected \"}\"" }] } });
    expect(await s.play.start()).toBe(false);
    expect(s.play.state.value).toBe("stopped");
    expect(s.play.diagnostics.value[0]!.message).toContain("scripts/A.ts:3:5");
    expect(liveMessage.value).toContain("Cannot play: a script has errors");
    expect(s.transport.posted).toEqual([]);
    expect(s.doc.history.depth).toBe(0);
  });

  it("a frame that fails to load the scene, or never answers, ends the session with the reason", async () => {
    const s = setup({ answer: false });
    s.transport.onPost = (m) => {
      if (m.t === "load") queueMicrotask(() => s.transport.emit({ t: "loaded", id: m.id, ok: false, diagnostics: [{ severity: "error", code: "script/failed", message: "scripts/A.ts: oops" }], entities: 0 }));
    };
    expect(await s.play.start()).toBe(false);
    expect(liveMessage.value).toContain("Cannot play: scripts/A.ts: oops");
    expect(s.play.state.value).toBe("stopped");
    expect(s.transport.disposed).toBe(true);
    const silent = setup({ answer: false });
    expect(await silent.play.start()).toBe(false);
    expect(liveMessage.value).toContain("the play frame did not answer");
    expect(silent.play.state.value).toBe("stopped");
  });

  it("a second start while playing does nothing, and without a document or a builder it says so", async () => {
    const s = setup();
    await s.play.start();
    expect(await s.play.start()).toBe(false);
    s.play.stop();
    const h = hudEditor();
    expect(await h.editor.play.start()).toBe(false);
    expect(liveMessage.value).toContain("Cannot play");
  });
});

describe("PlaySession: hot reload (R2.3)", () => {
  it("sends the compiled code of every script that was rebuilt while playing, and stops when the scene stops", async () => {
    const s = setup();
    await s.play.start();
    s.transport.posted.length = 0;
    s.editor.emitScriptsBuilt({ changed: ["scripts/Pickup.ts", "scripts/Spawner.ts"], modules: { "scripts/Pickup.ts": "exports.a=1", "scripts/Spawner.ts": "exports.b=2", "scripts/Other.ts": "x" } });
    expect(s.transport.posted).toEqual([
      { t: "module", file: "scripts/Pickup.ts", code: "exports.a=1" },
      { t: "module", file: "scripts/Spawner.ts", code: "exports.b=2" },
    ]);
    s.play.stop();
    s.transport.posted.length = 0;
    s.editor.emitScriptsBuilt({ changed: ["scripts/Pickup.ts"], modules: { "scripts/Pickup.ts": "exports.a=3" } });
    expect(s.transport.posted).toEqual([]);
  });

  it("nothing is sent when the scene is not playing", () => {
    const s = setup();
    s.editor.emitScriptsBuilt({ changed: ["scripts/Pickup.ts"], modules: { "scripts/Pickup.ts": "x" } });
    expect(s.transport.posted).toEqual([]);
  });
});
