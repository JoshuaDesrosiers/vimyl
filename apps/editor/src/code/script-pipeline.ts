/**
 * From the text of a script to the inspector (spec `editor-scripts`, R2.2 and R2.4).
 *
 * After a pause in typing (or on save) the changed scripts are compiled by the build worker (esbuild-wasm, source maps inline),
 * the schemas of their component classes are read by the schema worker (500 ms per module), and the result is published as
 * `project.extractedSchemas`, which the inspector's registry uses in place of the static scan. A script that does not compile
 * keeps the schemas it had; its errors go to the Problems panel. When one class of a script disappears and another appears, the
 * pipeline reports it as a probable rename, so the editor can offer to update the `.grd` references.
 *
 * Everything that runs scripts is behind two interfaces (`ScriptBuilder`, `SchemaSource`), so this class is tested with fakes.
 */
import { effect, signal } from "@preact/signals-react";
import type { ComponentSchema } from "@griddle/lang";
import type { Project } from "../model/project";
import type { ScriptModules, WireDiagnostic } from "../play/protocol";
import type { ScriptBuilder } from "../play/script-build";
import type { Extracted } from "./schema-extract";

/** What reads schemas out of compiled modules (`SchemaClient`). */
export interface SchemaSource {
  extract(modules: ScriptModules, paths: readonly string[]): Promise<Extracted[]>;
}

/** A component class that looks renamed: one went away and one came in the same script. */
export interface RenameCandidate {
  path: string;
  from: string;
  to: string;
}

/** What a finished build tells its listeners. */
export interface BuildEvent {
  /** Scripts whose compiled code changed. */
  changed: string[];
  /** Every script's compiled code. */
  modules: ScriptModules;
}

/** Timers the pipeline waits with (a test steps them). */
export interface PipelineTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const REAL: PipelineTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as number) };

/** The pause between the last keystroke in a script and its build. */
export const BUILD_DELAY_MS = 300;

/** `scripts/A.ts:3:5: message` becomes its parts. */
export function locateMessage(message: string): { path: string; line: number; col: number; text: string } | null {
  const m = /^(\S+?\.ts):(\d+):(\d+): ([\s\S]*)$/.exec(message);
  return m === null ? null : { path: m[1]!, line: Number(m[2]), col: Number(m[3]), text: m[4]! };
}

/** Component class names that went away and came in, as a rename when there is exactly one of each. */
export function detectRename(path: string, before: readonly ComponentSchema[], after: readonly ComponentSchema[]): RenameCandidate | null {
  const was = new Set(before.map((s) => s.type));
  const now = new Set(after.map((s) => s.type));
  const gone = [...was].filter((t) => !now.has(t));
  const came = [...now].filter((t) => !was.has(t));
  return gone.length === 1 && came.length === 1 ? { path, from: gone[0]!, to: came[0]! } : null;
}

/**
 * The script pipeline of a project.
 *
 * @example
 * const pipeline = new ScriptPipeline(project, builder, schemaClient);
 * pipeline.start();                    // builds everything now, then follows the scripts' text
 * pipeline.onRename((r) => offer(r));
 */
export class ScriptPipeline {
  /** The compile and schema problems of the last build, for the Problems panel. */
  readonly problems = signal<readonly WireDiagnostic[]>([]);
  /** True while a build is waiting or running. */
  readonly busy = signal(false);
  /** The compiled code of every script that compiled, by path. */
  modules: Record<string, string> = {};
  /** Milliseconds the last build took (compile and extraction). */
  lastMs = 0;

  private readonly built = new Map<string, string>();
  private readonly schemas = new Map<string, ComponentSchema[]>();
  private readonly problemsOf = new Map<string, WireDiagnostic[]>();
  /** The text of each script that last failed to compile: its errors are about that text only. */
  private readonly failed = new Map<string, string>();
  private readonly buildListeners = new Set<(e: BuildEvent) => void>();
  private readonly renameListeners = new Set<(r: RenameCandidate) => void>();
  private timer: unknown = null;
  private running: Promise<boolean> | null = null;
  private again = false;
  private stop: (() => void) | null = null;

  constructor(
    private readonly project: Project,
    private readonly builder: ScriptBuilder,
    private readonly extractor: SchemaSource,
    private readonly timers: PipelineTimers = REAL,
    private readonly delay = BUILD_DELAY_MS,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Builds every script now, and builds again (after a pause) whenever a script's text changes. */
  start(): Promise<boolean> {
    if (this.stop === null) {
      let first = true;
      this.stop = effect(() => {
        const scripts = this.project.scripts.value;
        void scripts;
        if (first) first = false;
        else this.schedule();
      });
    }
    return this.flush();
  }

  /** Stops following the scripts. */
  dispose(): void {
    this.stop?.();
    this.stop = null;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  /** Calls `fn` after every build that compiled something new. Returns the function that removes it. */
  onBuilt(fn: (e: BuildEvent) => void): () => void {
    this.buildListeners.add(fn);
    return () => void this.buildListeners.delete(fn);
  }

  /** Calls `fn` when a build looks like a rename of a component class. */
  onRename(fn: (r: RenameCandidate) => void): () => void {
    this.renameListeners.add(fn);
    return () => void this.renameListeners.delete(fn);
  }

  private schedule(): void {
    this.busy.value = true;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = null;
      void this.build();
    }, this.delay);
  }

  /** Builds now (a save): cancels the wait. Resolves true when every script compiled. */
  flush(): Promise<boolean> {
    if (this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
    return this.build();
  }

  private build(): Promise<boolean> {
    if (this.running !== null) {
      // A build is running: run once more when it ends, with the text as it is by then.
      this.again = true;
      return this.running;
    }
    this.busy.value = true;
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.build();
      } else this.busy.value = this.timer !== null;
    });
    return this.running;
  }

  private async run(): Promise<boolean> {
    const t0 = this.now();
    const scripts = this.project.scripts.peek();
    // Scripts that were removed leave nothing behind.
    for (const path of [...this.built.keys()]) {
      if (!scripts.has(path)) {
        this.built.delete(path);
        this.schemas.delete(path);
        this.problemsOf.delete(path);
        delete this.modules[path];
      }
    }
    // The errors of a text that is gone are gone with it.
    for (const [path, text] of [...this.failed]) {
      if (scripts.get(path)?.text !== text) {
        this.failed.delete(path);
        this.problemsOf.delete(path);
      }
    }
    const changed = new Map<string, string>();
    for (const [path, s] of scripts) if (this.built.get(path) !== s.text) changed.set(path, s.text);
    if (changed.size === 0) {
      this.publish();
      return this.allOk();
    }
    const r = await this.builder.build(changed);
    // The text moved on while compiling: this result is stale, the next run handles it.
    const stale = [...changed].some(([p, text]) => this.project.scripts.peek().get(p)?.text !== text);
    const compiled: string[] = [];
    if (r.ok) {
      for (const [path, text] of changed) {
        const code = r.modules[path.replace(/^\.\//, "")] ?? r.modules[path];
        if (code === undefined) continue;
        this.modules[path] = code;
        this.built.set(path, text);
        compiled.push(path);
        this.problemsOf.set(path, r.diagnostics.filter((d) => d.where === path));
        this.failed.delete(path);
      }
    } else {
      // One failing script fails the whole request: say which, and keep every earlier result.
      for (const [path, text] of changed) {
        this.problemsOf.set(path, r.diagnostics.filter((d) => d.where === path));
        this.failed.set(path, text);
      }
      const orphan = r.diagnostics.filter((d) => d.where === undefined || !changed.has(d.where));
      if (orphan.length > 0) this.problemsOf.set("", orphan);
    }
    if (compiled.length > 0) await this.extract(compiled, stale);
    this.lastMs = this.now() - t0;
    this.publish();
    if (compiled.length > 0 && !stale) for (const fn of this.buildListeners) fn({ changed: compiled, modules: { ...this.modules } });
    return r.ok && this.allOk();
  }

  private allOk(): boolean {
    for (const list of this.problemsOf.values()) if (list.some((d) => d.severity === "error")) return false;
    return true;
  }

  /** Reads the schemas of the scripts that compiled, and of the scripts that import them (a base class may have changed). */
  private async extract(compiled: readonly string[], stale: boolean): Promise<void> {
    const targets = new Set(compiled);
    for (const [path, code] of Object.entries(this.modules)) {
      if (targets.has(path)) continue;
      for (const c of compiled) if (importsOf(code, path).includes(c)) targets.add(path);
    }
    const results = await this.extractor.extract({ ...this.modules }, [...targets]);
    if (stale) return;
    for (const r of results) {
      const before = this.schemas.get(r.path) ?? this.project.extractedSchemas.peek().get(r.path) ?? [];
      const own = this.problemsOf.get(r.path) ?? [];
      this.problemsOf.set(r.path, [...own.filter((d) => d.code.startsWith("script/") && !["script/timeout", "script/failed", "script/missing"].includes(d.code)), ...r.diagnostics]);
      if (r.diagnostics.some((d) => d.severity === "error")) continue;
      this.schemas.set(r.path, r.schemas);
      if (compiled.includes(r.path)) {
        const rename = detectRename(r.path, before, r.schemas);
        if (rename !== null) for (const fn of this.renameListeners) fn(rename);
      }
    }
  }

  /** Publishes the schemas to the project and the problems to the panel. */
  private publish(): void {
    const next = new Map<string, readonly ComponentSchema[]>();
    for (const [path, list] of this.schemas) if (this.project.scripts.peek().has(path)) next.set(path, list);
    this.project.extractedSchemas.value = next;
    this.problems.value = [...this.problemsOf.values()].flat();
  }
}

/** The scripts a compiled module imports (`require("./Other")`), as paths of the project. */
export function importsOf(code: string, from: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/require\(\s*["'](\.[^"']*)["']\s*\)/g)) {
    const parts = from.split("/").slice(0, -1);
    for (const seg of m[1]!.split("/")) {
      if (seg === "." || seg === "") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    const base = parts.join("/");
    out.push(base.endsWith(".ts") ? base : `${base}.ts`);
  }
  return out;
}
