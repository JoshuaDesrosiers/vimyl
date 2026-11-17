/**
 * The play frame's side of the protocol. It runs inside `<iframe sandbox="allow-scripts">`, with the same runtime the stage and
 * exported games use: it mounts the `.grd` text the editor sends with the user's compiled scripts, plays it, applies live patches
 * and view model writes, and reports state changes, view model changes (including those scripts make), diagnostics and frame
 * cost, batched once per animation frame. The DOM and the runtime are injected so the whole thing is testable.
 */
import type { Scene } from "@griddle/core";
import type { Diagnostic } from "@griddle/lang";
import type { MountOptions, MountResult, Player } from "@griddle/runtime";
import { sigOf } from "../animate/machine-live";
import { applyPatches } from "../stage/patches";
import { parseToFrame, type DataValue, type FromFrame, type ToFrame, type WireDiagnostic } from "./protocol";
import { evaluateModule, SCRIPT_URL } from "./script-build";
import { inlineSourceMap } from "../code/inline-map";

/** What the frame host needs from its page. */
export interface FrameDeps {
  /** The element the player mounts into. */
  container: HTMLElement;
  send(message: FromFrame): void;
  mount(target: HTMLElement, input: string, options: MountOptions): Promise<MountResult>;
  /** The modules scripts may import, by specifier (`@griddle/engine`, `@griddle/physics`, `@griddle/fx`). */
  modules: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** Schedules `cb` before the next paint. Returns a handle for `cancel`. */
  frame(cb: () => void): number;
  cancel(handle: number): void;
  /** Extra mount options (a test passes its fake page here). */
  mountOptions?: MountOptions;
  /** Evaluates compiled script code. Default: `new Function`. */
  evaluate?: (code: string, require: (id: string) => unknown, name?: string) => Record<string, unknown>;
  /** Wraps the player's frame loop so the cost of a frame can be timed. Optional. */
  now?: () => number;
}

function wire(d: Diagnostic): WireDiagnostic {
  return { severity: d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info", code: d.code, message: d.message };
}

/**
 * The frame host.
 *
 * @example
 * const host = new FrameHost(deps);
 * window.addEventListener("message", (e) => host.handle(e.data));
 * deps.send({ t: "ready" });
 */
export class FrameHost {
  private player: Player | null = null;
  private poll = -1;
  private seen = new Map<string, DataValue>();
  private versions = new Map<string, Uint32Array>();
  private lastStats = 0;
  /** CPU milliseconds of the last frame, set by the wrapped loop. */
  frameMs = 0;
  private disposed = false;

  constructor(private readonly deps: FrameDeps) {}

  /** Handles one raw message from the page. Invalid messages are ignored. */
  handle(raw: unknown): void {
    const m = parseToFrame(raw);
    if (m === null || this.disposed) return;
    void this.dispatch(m);
  }

  private async dispatch(m: ToFrame): Promise<void> {
    switch (m.t) {
      case "load":
        await this.load(m);
        break;
      case "module":
        this.reload(m.file, m.code);
        break;
      case "play":
        this.player?.play();
        break;
      case "pause":
        this.player?.pause();
        break;
      case "stop":
        this.teardown();
        break;
      case "patch": {
        const p = this.player;
        if (p === null) break;
        if (!applyPatches(p.scene, m.patches)) this.deps.send({ t: "diag", d: { severity: "warning", code: "play/patch-failed", message: "a live edit could not be applied to the running scene; stop and play again to see it" } });
        break;
      }
      case "setData": {
        const p = this.player;
        const dot = m.path.indexOf(".");
        if (p === null || dot <= 0) break;
        p.setData({ [m.path.slice(0, dot)]: { [m.path.slice(dot + 1)]: m.value } });
        break;
      }
      case "fire":
        this.player?.fire(m.path);
        break;
    }
  }

  /** The compiled scripts of the loaded scene, by path, and the modules evaluated from them. */
  private readonly sources: Record<string, string> = Object.create(null) as Record<string, string>;
  private readonly cache = new Map<string, Record<string, unknown>>();
  private maps: { add(file: string, json: unknown): void } | null = null;

  /** Source maps of every script, so a thrown error names the line of the TypeScript, not of the compiled code. */
  private trackSourceMaps(scene: Scene): void {
    const engine = this.deps.modules["@griddle/engine"] as { SourceMaps?: new () => { add(file: string, json: unknown): void } } | undefined;
    if (engine?.SourceMaps === undefined) return;
    const maps = new engine.SourceMaps();
    for (const [path, code] of Object.entries(this.sources)) {
      const json = inlineSourceMap(code);
      if (json !== null) maps.add(`${SCRIPT_URL}${path}`, json);
    }
    this.maps = maps;
    (scene as unknown as { sourceMaps: unknown }).sourceMaps = maps;
  }

  /** A diagnostic as it travels: with the script, line and column of an error in a script when the stack says where. */
  private wireOf(d: Diagnostic & { nodeId?: string; stack?: string }): WireDiagnostic {
    const w: WireDiagnostic = { severity: d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info", code: d.code, message: d.message };
    if (d.nodeId !== undefined) w.where = d.nodeId;
    if (d.stack !== undefined && d.stack !== "") {
      w.stack = d.stack;
      const at = /([^\s()@:]+\.ts):(\d+):(\d+)/.exec(d.stack);
      if (at !== null) {
        w.path = at[1]!;
        w.line = Number(at[2]);
        w.col = Number(at[3]);
      }
    }
    return w;
  }

  /**
   * Hot reload (spec `editor-scripts`, R2.3): a script was saved while playing. Its new code is evaluated, and every component class
   * it exports replaces the old one in the running scene; instances keep the values of the fields whose name and type still match.
   */
  private reload(file: string, code: string): void {
    const p = this.player;
    const engine = this.deps.modules["@griddle/engine"] as { hotReload?: (scene: Scene, name: string, ctor: unknown, options?: unknown) => { diagnostics: Diagnostic[]; replaced: number }; extractModule?: (mod: unknown, options?: unknown) => { classes: { name: string; ctor: unknown }[] } } | undefined;
    if (p === null || engine?.hotReload === undefined || engine.extractModule === undefined) return;
    this.sources[file] = code;
    // Everything evaluated from the old code is dropped: the classes of the other scripts that import this one are rebuilt on demand.
    this.cache.clear();
    const evaluate = this.deps.evaluate ?? evaluateModule;
    const send = this.deps.send;
    const shared = (id: string): unknown => {
      const mod = Object.prototype.hasOwnProperty.call(this.deps.modules, id) ? this.deps.modules[id] : undefined;
      if (mod === undefined) throw new Error(`script imports "${id}", which the play frame does not provide`);
      return mod;
    };
    const load = (path: string): Record<string, unknown> => {
      const hit = this.cache.get(path);
      if (hit !== undefined) return hit;
      const exports = evaluate(
        this.sources[path]!,
        (id) => {
          if (!id.startsWith(".")) return shared(id);
          const parts = path.split("/").slice(0, -1);
          for (const seg of id.split("/")) {
            if (seg === "." || seg === "") continue;
            if (seg === "..") parts.pop();
            else parts.push(seg);
          }
          const base = parts.join("/");
          const target = [base, `${base}.ts`, `${base}/index.ts`].find((c) => Object.prototype.hasOwnProperty.call(this.sources, c));
          if (target === undefined) throw new Error(`${path} imports "${id}", which is not a script of the project`);
          return load(target);
        },
        path,
      );
      this.cache.set(path, exports);
      return exports;
    };
    const fail = (message: string): void => send({ t: "diag", d: { severity: "error", code: "script/reload-failed", message: `${file}: ${message}`, path: file } });
    let exports: Record<string, unknown>;
    try {
      exports = load(file);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
      return;
    }
    const maps = this.maps;
    const json = inlineSourceMap(code);
    if (maps !== null && json !== null) maps.add(`${SCRIPT_URL}${file}`, json);
    let replaced = 0;
    for (const c of engine.extractModule(exports, { source: { script: `./${file}` } }).classes) {
      const r = engine.hotReload(p.scene, c.name, c.ctor, { source: { script: `./${file}` } });
      replaced += r.replaced;
      for (const d of r.diagnostics) send({ t: "diag", d: this.wireOf(d) });
    }
    p.scene.refresh?.();
    send({ t: "diag", d: { severity: "info", code: "script/reloaded", message: `${file} reloaded${replaced > 0 ? `: ${replaced} ${replaced === 1 ? "instance" : "instances"} updated` : ""}`, path: file } });
  }

  private teardown(): void {
    if (this.poll >= 0) this.deps.cancel(this.poll);
    this.poll = -1;
    this.player?.destroy();
    this.player = null;
    this.maps = null;
  }

  private async load(m: Extract<ToFrame, { t: "load" }>): Promise<void> {
    this.teardown();
    const { send } = this.deps;
    const evaluate = this.deps.evaluate ?? evaluateModule;
    const shared = (id: string): unknown => {
      const mod = Object.prototype.hasOwnProperty.call(this.deps.modules, id) ? this.deps.modules[id] : undefined;
      if (mod === undefined) throw new Error(`script imports "${id}", which the play frame does not provide`);
      return mod;
    };
    // Scripts may import each other with relative paths: a module is evaluated once, when it is first required.
    const sources = this.sources;
    for (const k of Object.keys(sources)) delete sources[k];
    Object.assign(sources, m.scripts);
    const cache = this.cache;
    cache.clear();
    const loading = new Set<string>();
    const resolve = (from: string, id: string): string | null => {
      const parts = from.split("/").slice(0, -1);
      for (const seg of id.split("/")) {
        if (seg === "." || seg === "") continue;
        if (seg === "..") parts.pop();
        else parts.push(seg);
      }
      const base = parts.join("/");
      for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) if (Object.prototype.hasOwnProperty.call(sources, candidate)) return candidate;
      return null;
    };
    const load = (path: string): Record<string, unknown> => {
      const hit = cache.get(path);
      if (hit !== undefined) return hit;
      if (loading.has(path)) throw new Error(`${path} imports itself through a cycle`);
      loading.add(path);
      try {
        const exports = evaluate(sources[path]!, (id) => {
          if (!id.startsWith(".")) return shared(id);
          const target = resolve(path, id);
          if (target === null) throw new Error(`${path} imports "${id}", which is not a script of the project`);
          return load(target);
        }, path);
        cache.set(path, exports);
        return exports;
      } finally {
        loading.delete(path);
      }
    };
    const scripts: Record<string, Record<string, unknown>> = {};
    for (const path of Object.keys(sources)) {
      try {
        scripts[path] = load(path);
      } catch (e) {
        send({ t: "loaded", id: m.id, ok: false, diagnostics: [{ severity: "error", code: "script/failed", message: `${path}: ${e instanceof Error ? e.message : String(e)}`, where: path }], entities: 0 });
        return;
      }
    }
    let result: MountResult;
    try {
      result = await this.deps.mount(this.deps.container, m.source, { artboard: m.artboard, scripts, autoplay: false, fit: "integer", dev: true, ...this.deps.mountOptions });
    } catch (e) {
      send({ t: "loaded", id: m.id, ok: false, diagnostics: [{ severity: "error", code: "play/mount-failed", message: e instanceof Error ? e.message : String(e) }], entities: 0 });
      return;
    }
    if (this.disposed) {
      if (result.ok) result.player.destroy();
      return;
    }
    if (!result.ok) {
      send({ t: "loaded", id: m.id, ok: false, diagnostics: result.diagnostics.map(wire), entities: 0 });
      return;
    }
    const p = result.player;
    this.player = p;
    this.trackSourceMaps(p.scene);
    p.on("state", ({ machine, state }) => {
      // Which transition took the machine there, so the editor's graph can show it.
      const runner = p.scene.machines.find((r) => r.machine.name === machine);
      const transition = runner === undefined ? null : sigOf(runner.machine, runner.machine.lastTransition);
      send({ t: "state", machine, state, ...(transition !== null ? { transition } : {}) });
    });
    p.on("diagnostic", (d) => send({ t: "diag", d: this.wireOf(d) }));
    let entities = 0;
    for (const n of p.scene.nodes) if (n !== null) entities++;
    send({ t: "loaded", id: m.id, ok: true, diagnostics: result.diagnostics.map(wire), entities });
    // The machines are already in their first state: report it, because the player only announces changes.
    for (const r of p.scene.machines) send({ t: "state", machine: r.machine.name, state: r.machine.states[r.machine.state] ?? "" });
    this.seen.clear();
    this.versions.clear();
    this.sendData(p.scene, true);
    this.schedule();
  }

  /** Reports the view model values that changed since the last report (all of them when `all`). */
  private sendData(scene: Scene, all: boolean): void {
    const changes: [string, DataValue][] = [];
    for (const vm of scene.viewModelList) {
      let last = this.versions.get(vm.name);
      if (last === undefined) {
        last = new Uint32Array(vm.versions.length).fill(0xffffffff);
        this.versions.set(vm.name, last);
      }
      for (let i = 0; i < vm.props.length; i++) {
        const prop = vm.props[i]!;
        if (prop.type === "trigger") continue;
        if (!all && last[i] === vm.versions[i]) continue;
        last[i] = vm.versions[i]!;
        const v = vm.values[i];
        const path = `${vm.name}.${prop.name}`;
        if (v === undefined || this.seen.get(path) === v) continue;
        this.seen.set(path, v);
        changes.push([path, v]);
      }
    }
    if (changes.length > 0) this.deps.send({ t: "data", changes });
  }

  private schedule(): void {
    this.poll = this.deps.frame(() => {
      this.poll = -1;
      const p = this.player;
      if (p === null || this.disposed) return;
      this.sendData(p.scene, false);
      const now = this.deps.now?.() ?? 0;
      if (now - this.lastStats >= 250) {
        this.lastStats = now;
        let ents = 0;
        for (const n of p.scene.nodes) if (n !== null) ents++;
        this.deps.send({ t: "stats", ms: this.frameMs, ents });
      }
      this.schedule();
    });
  }

  dispose(): void {
    this.disposed = true;
    this.teardown();
  }
}
