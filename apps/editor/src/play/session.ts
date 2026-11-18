/**
 * Play in the editor. `PlaySession` runs the scene in the sandboxed play frame (the same runtime the stage and exported games
 * use), forwards live edits to it, shows what the scene does back in the Data panel and the status bar, and on Stop puts the
 * document back exactly as it was before Play.
 *
 * What is edited while playing is edited in the document, so the inspector and the Data panel need no second code path. Those
 * commands sit on the undo stack above a mark taken at Play; Stop undoes everything above the mark, and "Keep changes" moves
 * the mark up (and writes the live view model values into the document), so what was tried while playing can be kept.
 */
import { computed, signal } from "@preact/signals-react";
import { print } from "@griddle/lang";
import type { Editor } from "../app/editor";
import type { CommandId } from "../app/shortcuts";
import type { Change } from "../commands/stack";
import type { Doc } from "../model/doc";
import { astIndexOf, type TransitionSig } from "../animate/machine-live";
import { announce } from "../theme/announce";
import type { planSetValue as PlanSetValue } from "../panels/data-model";

let planSetValue: typeof PlanSetValue | null = null;
import { findViewModel } from "../model/tree";
import { patchesFor } from "../stage/patches";
import type { DataValue, FromFrame, ToFrame, Transport, WireDiagnostic } from "./protocol";
import type { ScriptBuilder } from "./script-build";

/** The states of a play session. */
export type PlayState = "stopped" | "loading" | "playing";

/** What the session needs from the page. */
export interface PlayDeps {
  builder: ScriptBuilder;
  /** Milliseconds to wait for the frame to load the scene. */
  loadTimeoutMs?: number;
  /** Replaces the default handshake with the `PlayFrame` component (tests pass a fake transport here). */
  openFrame?: () => Promise<Transport<ToFrame, FromFrame>>;
  closeFrame?: () => void;
}

/** The most diagnostics kept (a script failing every frame must not fill the memory). */
const MAX_DIAGNOSTICS = 200;

/**
 * The play session.
 *
 * @example
 * editor.play.configure({ builder });
 * await editor.play.start();
 * editor.play.stop();
 */
export class PlaySession {
  readonly state = signal<PlayState>("stopped");
  /** Errors and warnings from building the scripts and from the running scene. */
  readonly diagnostics = signal<readonly WireDiagnostic[]>([]);
  /** Machine states while playing: `Hud_Logic: idle`. */
  readonly machines = signal<ReadonlyMap<string, string>>(new Map());
  /** Set while the play frame is wanted: the `PlayFrame` component renders the iframe for it. */
  readonly frame = signal<{ id: number } | null>(null);
  /** True when stopping now would discard changes made while playing (so "Keep changes" has something to keep). */
  readonly hasChanges = signal(false);

  private deps: PlayDeps | null = null;
  private transport: Transport<ToFrame, FromFrame> | null = null;
  private offListen: (() => void) | null = null;
  private offDoc: (() => void) | null = null;
  private offScripts: (() => void) | null = null;
  private doc: Doc | null = null;
  private baseline = 0;
  private frameId = 0;
  private loadId = 0;
  private waiting: ((m: Extract<FromFrame, { t: "loaded" }> | null) => void) | null = null;
  private provide: ((t: Transport<ToFrame, FromFrame>) => void) | null = null;
  private warnedStructural = false;
  private run = 0;
  readonly playing = computed(() => this.state.value === "playing");

  constructor(private readonly editor: Editor) {
    editor.onCommand((cmd: CommandId) => {
      if (cmd === "togglePlay") {
        if (this.state.peek() === "stopped") void this.start();
        else this.stop();
        return true;
      }
      if (cmd === "stop" && this.state.peek() !== "stopped") {
        this.stop();
        return true;
      }
      return false;
    });
  }

  /** The script compiler the session was configured with (Code mode shares it), or `null`. */
  get builder(): ScriptBuilder | null {
    return this.deps?.builder ?? null;
  }

  /** Gives the session the script builder and, optionally, its own frame handshake. */
  configure(deps: PlayDeps): void {
    this.deps = deps;
  }

  /** Called by the `PlayFrame` component with the transport of the iframe it rendered. */
  provideTransport(t: Transport<ToFrame, FromFrame>): void {
    this.provide?.(t);
  }

  private openFrame(): Promise<Transport<ToFrame, FromFrame>> {
    if (this.deps?.openFrame !== undefined) return this.deps.openFrame();
    return new Promise((resolve) => {
      this.provide = resolve;
      this.frame.value = { id: ++this.frameId };
    });
  }

  private closeFrame(): void {
    this.provide = null;
    this.deps?.closeFrame?.();
    this.frame.value = null;
  }

  private fail(message: string, diagnostics: readonly WireDiagnostic[] = []): false {
    this.diagnostics.value = diagnostics;
    this.cleanup();
    announce(`Cannot play: ${message}`);
    return false;
  }

  /**
   * Starts playing: builds the scripts, opens the frame, loads the scene, plays. Resolves true when it is playing. Failures are
   * announced and leave the editor as it was.
   */
  async start(): Promise<boolean> {
    // "Keep changes" writes view model values with the Data panel's helper: it loads with Play, not with the editor.
    planSetValue ??= (await import("../panels/data-model")).planSetValue;
    const doc = this.editor.doc.peek();
    if (this.state.peek() !== "stopped") return false;
    if (doc === null || this.deps === null) {
      announce("Cannot play: no document is open");
      return false;
    }
    const run = ++this.run;
    this.doc = doc;
    // Everything edited from here on is play-mode editing: sealed off from earlier edits so it can be undone alone.
    doc.history.endGesture();
    this.baseline = doc.history.depth;
    this.hasChanges.value = false;
    this.state.value = "loading";
    this.diagnostics.value = [];
    this.machines.value = new Map();
    this.warnedStructural = false;
    announce("Starting the scene");

    const project = this.editor.project.peek();
    const scripts = new Map<string, string>();
    for (const [path, s] of project.scripts.peek()) scripts.set(path, s.text);
    const built = await this.deps.builder.build(scripts);
    if (run !== this.run) return false;
    if (!built.ok) return this.fail("a script has errors", built.diagnostics);

    const file = doc.file.peek();
    const board = this.artboardName();
    if (board === null) return this.fail("the file has no artboard");
    let transport: Transport<ToFrame, FromFrame>;
    try {
      transport = await this.openFrame();
    } catch (e) {
      return this.fail(e instanceof Error ? e.message : String(e));
    }
    if (run !== this.run) {
      transport.dispose();
      return false;
    }
    this.transport = transport;
    this.offListen = transport.listen((m) => this.onFrame(m));

    const id = ++this.loadId;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loaded = new Promise<Extract<FromFrame, { t: "loaded" }> | null>((resolve) => {
      this.waiting = resolve;
      timer = setTimeout(() => resolve(null), this.deps?.loadTimeoutMs ?? 15_000);
    });
    transport.post({ t: "load", id, source: print(file), artboard: board, scripts: built.modules });
    const r = await loaded;
    clearTimeout(timer);
    this.waiting = null;
    if (run !== this.run) return false;
    if (r === null) return this.fail("the play frame did not answer");
    this.diagnostics.value = [...built.diagnostics, ...r.diagnostics];
    if (!r.ok) {
      const first = r.diagnostics.find((d) => d.severity === "error");
      return this.fail(first?.message ?? "the scene could not be loaded", this.diagnostics.peek());
    }

    this.editor.live.attach({ setData: (path, value) => transport.post({ t: "setData", path, value }), fire: (path) => transport.post({ t: "fire", path }) });
    this.offDoc = doc.onChange((c) => this.onDocChange(doc, c));
    // A script saved while playing is swapped into the running scene (hot reload, spec editor-scripts R2.3).
    this.offScripts = this.editor.onScriptsBuilt((e) => {
      for (const file of e.changed) {
        const code = e.modules[file];
        if (code !== undefined) transport.post({ t: "module", file, code });
      }
    });
    this.state.value = "playing";
    transport.post({ t: "play" });
    announce("Playing");
    return true;
  }

  private artboardName(): string | null {
    const doc = this.doc;
    if (doc === null) return null;
    const owner = this.editor.project.peek().activeOwner.peek();
    const boards = doc.file.peek().decls.filter((d) => d.kind === "artboard");
    const own = boards.find((d) => d.name === owner);
    return (own ?? boards[0])?.name ?? null;
  }

  private onFrame(m: FromFrame): void {
    switch (m.t) {
      case "loaded":
        this.waiting?.(m);
        break;
      case "data":
        this.editor.live.receive(m.changes);
        break;
      case "state": {
        const next = new Map(this.machines.peek());
        next.set(m.machine, m.state);
        this.machines.value = next;
        this.editor.stats.value = { ...this.editor.stats.peek(), state: [...next].map(([a, b]) => `${a}: ${b}`).join(", ") };
        this.reportToGraph(m.machine, m.state, m.transition ?? null);
        announce(`${m.machine}: ${m.state}`);
        break;
      }
      case "diag": {
        const list = this.diagnostics.peek();
        if (list.length < MAX_DIAGNOSTICS) this.diagnostics.value = [...list, m.d];
        if (m.d.severity === "error") announce(`Error: ${m.d.message}`);
        break;
      }
      case "stats":
        this.editor.stats.value = { ...this.editor.stats.peek(), ms: m.ms, entities: m.ents };
        break;
      case "escape":
        this.stop();
        break;
      case "ready":
        break;
    }
  }

  private onDocChange(doc: Doc, c: Change): void {
    this.hasChanges.value = doc.history.depth > this.baseline || this.hasChanges.peek();
    const owner = this.editor.project.peek().activeOwner.peek();
    if (owner === null || this.transport === null) return;
    const patches = patchesFor(c.ops, { owner, file: doc.file.peek(), registry: this.editor.project.peek().registry.peek() });
    if (patches === null) {
      if (!this.warnedStructural) {
        this.warnedStructural = true;
        announce("This edit changes the structure of the scene. Stop and play again to see it.");
      }
      return;
    }
    if (patches.length > 0) this.transport.post({ t: "patch", patches });
  }

  /**
   * Keeps what was done while playing: the view model values the running scene has now become the document's stored values, and
   * the edits so far stay when the scene stops. Returns how many properties were written.
   */
  keepChanges(): number {
    const doc = this.doc;
    if (doc === null || this.state.peek() !== "playing") return 0;
    const live = this.editor.live.values.peek();
    const ops = [];
    for (const [path, value] of live) {
      const dot = path.indexOf(".");
      const vm = path.slice(0, dot);
      const prop = path.slice(dot + 1);
      const decl = findViewModel(doc.file.peek(), vm);
      const p = decl?.decl.props.find((x) => x.name === prop);
      if (p === undefined || p.type === "trigger") continue;
      const op = planSetValue === null ? null : planSetValue(doc.file.peek(), vm, prop, value as DataValue);
      if (op !== null) ops.push(op);
    }
    if (ops.length > 0) doc.run("Keep play values", ops);
    this.baseline = doc.history.depth;
    doc.history.endGesture();
    this.hasChanges.value = false;
    announce(ops.length > 0 ? `Kept the changes, including ${ops.length} view model ${ops.length === 1 ? "value" : "values"}` : "Kept the changes");
    return ops.length;
  }

  /** Stops, closes the frame and, unless the changes were kept, restores the document exactly as it was when play started. */
  stop(): void {
    if (this.state.peek() === "stopped") return;
    this.cleanup();
    announce("Stopped");
  }

  private cleanup(): void {
    this.run++;
    this.waiting?.(null);
    this.waiting = null;
    this.transport?.post({ t: "stop" });
    this.offListen?.();
    this.offListen = null;
    this.offDoc?.();
    this.offDoc = null;
    this.offScripts?.();
    this.offScripts = null;
    this.transport?.dispose();
    this.transport = null;
    this.closeFrame();
    this.editor.live.detach();
    const doc = this.doc;
    this.doc = null;
    if (doc !== null) {
      const undone = doc.history.rewindTo(this.baseline);
      if (undone > 0) announce("The scene is back to how it was before Play");
    }
    this.hasChanges.value = false;
    this.machines.value = new Map();
    this.editor.animate.live.value = new Map();
    this.editor.stats.value = { ...this.editor.stats.peek(), state: "" };
    this.state.value = "stopped";
  }

  /** Tells the animate dock's graph which state a machine is in and the transition that got it there. */
  private reportToGraph(machine: string, state: string, sig: TransitionSig | null): void {
    const decl = this.editor.doc.peek()?.file.peek().decls.find((d) => d.kind === "machine" && d.name === machine);
    const transition = decl !== undefined && decl.kind === "machine" ? astIndexOf(decl, sig) : -1;
    const next = new Map(this.editor.animate.live.peek());
    next.set(machine, { state, transition });
    this.editor.animate.live.value = next;
  }}
