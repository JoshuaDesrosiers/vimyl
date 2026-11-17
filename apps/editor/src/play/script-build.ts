/**
 * Turning the project's TypeScript scripts into something the play frame can run. Each script is transformed on its own,
 * in a worker: TypeScript is stripped, standard decorators (`@field`) are lowered, and the module becomes CommonJS, so the
 * frame can evaluate it with a `require` that hands out its own copies of `@griddle/engine`, `@griddle/physics` and
 * `@griddle/fx`. Nothing here runs a script: scripts execute only inside the sandboxed frame.
 */
import { normalizeScriptPath } from "@griddle/lang";
import type { ScriptModules, WireDiagnostic } from "./protocol";

/** The part of esbuild (native or wasm) this file uses. */
export interface EsbuildLike {
  transform(
    input: string,
    options: { loader: "ts"; format: "cjs"; target: string; sourcefile: string; sourcemap?: "inline" | false; tsconfigRaw?: string | object; logLevel?: "silent" },
  ): Promise<{ code: string; warnings: readonly { text: string }[] }>;
}

/** The result of compiling a set of scripts. */
export type BuildResult = { ok: true; modules: ScriptModules; diagnostics: WireDiagnostic[] } | { ok: false; diagnostics: WireDiagnostic[] };

/** Anything that can compile scripts: the worker, or a fake in tests. */
export interface ScriptBuilder {
  build(scripts: ReadonlyMap<string, string>): Promise<BuildResult>;
}

/** Options every transform uses: standard (TC39) decorators, modern output, an inline source map for error locations. */
export const TRANSFORM_OPTIONS = {
  loader: "ts" as const,
  format: "cjs" as const,
  target: "es2022",
  sourcemap: "inline" as const,
  logLevel: "silent" as const,
  tsconfigRaw: { compilerOptions: { experimentalDecorators: false, useDefineForClassFields: true } },
};

/**
 * Compiles scripts with the given esbuild. A script with a syntax error makes the whole build fail with one diagnostic per
 * failing script (the position is in the message); the others are still reported.
 *
 * @example
 * const r = await compileScripts(esbuild, new Map([["scripts/Mover.ts", source]]));
 */
export async function compileScripts(esbuild: EsbuildLike, scripts: ReadonlyMap<string, string>): Promise<BuildResult> {
  const modules: Record<string, string> = Object.create(null) as Record<string, string>;
  const diagnostics: WireDiagnostic[] = [];
  let failed = false;
  for (const [path, source] of scripts) {
    try {
      const r = await esbuild.transform(source, { ...TRANSFORM_OPTIONS, sourcefile: path });
      modules[normalizeScriptPath(path)] = r.code;
      for (const w of r.warnings) diagnostics.push({ severity: "warning", code: "script/warning", message: w.text, where: path });
    } catch (e) {
      failed = true;
      const errors = (e as { errors?: { text: string; location?: { line: number; column: number } | null }[] }).errors;
      if (errors !== undefined && errors.length > 0) {
        for (const err of errors) diagnostics.push({ severity: "error", code: "script/syntax", message: `${path}${err.location ? `:${err.location.line}:${err.location.column + 1}` : ""}: ${err.text}`, where: path });
      } else diagnostics.push({ severity: "error", code: "script/build-failed", message: `${path}: ${e instanceof Error ? e.message : String(e)}`, where: path });
    }
  }
  return failed ? { ok: false, diagnostics } : { ok: true, modules, diagnostics };
}

/** What the worker is sent and answers. */
export type WorkerRequest = { id: number; files: [string, string][] };
export type WorkerReply = { id: number; result: BuildResult };

/** The part of a `Worker` this file uses. */
export interface WorkerLike {
  postMessage(message: WorkerRequest): void;
  addEventListener(type: "message", cb: (e: { data: WorkerReply }) => void): void;
  addEventListener(type: "error", cb: (e: { message?: string }) => void): void;
  terminate(): void;
}

/**
 * A script builder that sends the work to a worker (`build.worker.ts`). A build that takes more than `timeoutMs` is abandoned
 * and the worker is replaced, so a hung transform cannot freeze the editor.
 */
export class WorkerScriptBuilder implements ScriptBuilder {
  private worker: WorkerLike | null = null;
  private next = 1;
  private readonly pending = new Map<number, (r: BuildResult) => void>();

  constructor(
    private readonly spawn: () => WorkerLike,
    private readonly timeoutMs = 10_000,
    private readonly setTimer: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms),
    private readonly clearTimer: (h: unknown) => void = (h) => clearTimeout(h as number),
  ) {}

  private ensure(): WorkerLike {
    if (this.worker !== null) return this.worker;
    const w = this.spawn();
    w.addEventListener("message", (e) => {
      const done = this.pending.get(e.data.id);
      if (done !== undefined) {
        this.pending.delete(e.data.id);
        done(e.data.result);
      }
    });
    w.addEventListener("error", (e) => this.fail(`the script compiler stopped: ${e.message ?? "unknown error"}`));
    this.worker = w;
    return w;
  }

  private fail(message: string): void {
    const pending = [...this.pending.values()];
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
    for (const done of pending) done({ ok: false, diagnostics: [{ severity: "error", code: "script/build-failed", message }] });
  }

  build(scripts: ReadonlyMap<string, string>): Promise<BuildResult> {
    if (scripts.size === 0) return Promise.resolve({ ok: true, modules: {}, diagnostics: [] });
    return new Promise<BuildResult>((resolve) => {
      const id = this.next++;
      const timer = this.setTimer(() => this.fail(`compiling the scripts took more than ${this.timeoutMs / 1000} s`), this.timeoutMs);
      this.pending.set(id, (r) => {
        this.clearTimer(timer);
        resolve(r);
      });
      try {
        this.ensure().postMessage({ id, files: [...scripts] });
      } catch (e) {
        this.clearTimer(timer);
        this.pending.delete(id);
        resolve({ ok: false, diagnostics: [{ severity: "error", code: "script/build-failed", message: e instanceof Error ? e.message : String(e) }] });
      }
    });
  }

  dispose(): void {
    this.fail("closed");
  }
}

/**
 * Evaluates a compiled module with a `require` the caller controls. Used by the play frame, the schema worker, and tests.
 * With a `name` the code gets a `sourceURL` (`griddle-script:scripts/Mover.ts`), so the frames of an error stack name the script
 * and the source map of the module can turn them into lines of the TypeScript the user wrote.
 */
export function evaluateModule(code: string, require: (id: string) => unknown, name?: string): Record<string, unknown> {
  const module = { exports: {} as Record<string, unknown> };
  if (name === undefined) new Function("module", "exports", "require", code)(module, module.exports, require);
  else {
    // An indirect eval, so the module sees no local of this function. The wrapper shares line 1 with the code (only its columns move).
    const fn = (0, eval)(`(function (module, exports, require) {${code}\n})\n//# sourceURL=${SCRIPT_URL}${name}`) as (m: unknown, e: unknown, r: (id: string) => unknown) => void;
    fn(module, module.exports, require);
    // Safari leaves the position of evaluated code out of `error.stack`; the class says which module it came from instead.
    for (const value of Object.values(module.exports)) {
      if (typeof value === "function") Object.defineProperty(value, "__sourceURL", { value: `${SCRIPT_URL}${name}`, configurable: true });
    }
  }
  return module.exports;
}

/** The scheme of the `sourceURL` of an evaluated script. */
export const SCRIPT_URL = "griddle-script:";
