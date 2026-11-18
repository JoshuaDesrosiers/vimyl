/**
 * Schema extraction (spec `editor-scripts`, R2.2): the compiled scripts are evaluated and `extractSchema` of the engine reads
 * the `@field` metadata of every component class they export, so the inspector shows the fields the code really declares.
 *
 * `extractModules` is the pure part. `schema.worker.ts` runs it in a worker that holds the engine, the physics and the fx
 * components (so `class X extends RigidBody` works); `SchemaClient` starts that worker, gives each module 500 ms, and replaces the
 * worker after every extraction, so one script's globals can never reach the next one's run. Scripts never run on the editor's
 * main thread (R3.1).
 */
import { extractModule } from "@griddle/core";
import type { ComponentSchema } from "@griddle/lang";
import { evaluateModule } from "../play/script-build";
import type { ScriptModules, WireDiagnostic } from "../play/protocol";
import { RpcClient, type RpcPort, type RpcTimers } from "./rpc";

/** The schemas one script file declares, and what went wrong reading them. */
export interface Extracted {
  path: string;
  schemas: ComponentSchema[];
  diagnostics: WireDiagnostic[];
}

/** Longest a single module may take to load and be read (an infinite loop in a constructor). */
export const MODULE_TIMEOUT_MS = 500;

/**
 * Evaluates one module of the project and reads its component classes.
 *
 * @param modules every compiled script (CommonJS), by path
 * @param shared  the modules scripts may import by name (`@griddle/engine`, `@griddle/physics`, `@griddle/fx`)
 * @param path    the module to read
 *
 * @example
 * const r = extractOne(modules, { "@griddle/engine": engine }, "scripts/Mover.ts");
 */
export function extractOne(modules: ScriptModules, shared: Readonly<Record<string, Readonly<Record<string, unknown>>>>, path: string): Extracted {
  const cache = new Map<string, Record<string, unknown>>();
  const loading = new Set<string>();
  const resolve = (from: string, id: string): string | null => {
    const parts = from.split("/").slice(0, -1);
    for (const seg of id.split("/")) {
      if (seg === "." || seg === "") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    const base = parts.join("/");
    for (const c of [base, `${base}.ts`, `${base}/index.ts`]) if (Object.prototype.hasOwnProperty.call(modules, c)) return c;
    return null;
  };
  const load = (p: string): Record<string, unknown> => {
    const hit = cache.get(p);
    if (hit !== undefined) return hit;
    if (loading.has(p)) throw new Error(`${p} imports itself through a cycle`);
    loading.add(p);
    try {
      const exports = evaluateModule(modules[p]!, (id) => {
        if (!id.startsWith(".")) {
          const mod = Object.prototype.hasOwnProperty.call(shared, id) ? shared[id] : undefined;
          if (mod === undefined) throw new Error(`imports "${id}", which scripts cannot use`);
          return mod;
        }
        const target = resolve(p, id);
        if (target === null) throw new Error(`imports "${id}", which is not a script of the project`);
        return load(target);
      }, p);
      cache.set(p, exports);
      return exports;
    } finally {
      loading.delete(p);
    }
  };
  if (!Object.prototype.hasOwnProperty.call(modules, path)) return { path, schemas: [], diagnostics: [{ severity: "error", code: "script/missing", message: `${path} was not compiled`, where: path }] };
  try {
    const { classes, diagnostics } = extractModule(load(path), { source: { script: `./${path}` } });
    return {
      path,
      schemas: classes.map((c) => c.schema),
      diagnostics: diagnostics.map((d) => ({ severity: d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info", code: d.code, message: d.message, where: path })),
    };
  } catch (e) {
    return { path, schemas: [], diagnostics: [{ severity: "error", code: "script/failed", message: `${path}: ${e instanceof Error ? e.message : String(e)}`, where: path }] };
  }
}

/** A module that times out is tried once more with this many times the deadline (a cold first load is not an endless loop). */
const RETRY_FACTOR = 4;

/** What the extraction worker is asked and answers. */
export interface ExtractRequest {
  op: "extract";
  modules: ScriptModules;
  path: string;
}

/**
 * The client of the extraction worker.
 *
 * @example
 * const client = new SchemaClient(() => new Worker(new URL("./schema.worker.ts", import.meta.url), { type: "module" }));
 * const results = await client.extract(modules, ["scripts/Mover.ts"]);
 */
export class SchemaClient {
  private rpc: RpcClient | null = null;
  private spare: RpcClient | null = null;
  /** Workers made so far (one per extraction, and one warming up for the next). */
  workers = 0;

  constructor(
    private readonly spawn: () => RpcPort,
    private readonly timers?: RpcTimers,
    private readonly timeoutMs = MODULE_TIMEOUT_MS,
  ) {}

  private fresh(): RpcClient {
    this.workers++;
    return new RpcClient(this.spawn, this.timers);
  }

  /**
   * Reads the schemas of `paths` (every one gets its own deadline). A module that does not answer in time is reported with
   * `script/timeout` and the worker is replaced; the others are still read.
   */
  async extract(modules: ScriptModules, paths: readonly string[]): Promise<Extracted[]> {
    let rpc = this.spare ?? this.fresh();
    this.spare = null;
    this.rpc = rpc;
    const out: Extracted[] = [];
    try {
      for (const path of paths) {
        let r = await rpc.request<Extracted>({ op: "extract", modules, path } satisfies Omit<ExtractRequest, never>, this.timeoutMs);
        if (!r.ok && r.reason === "timeout") {
          // The first load of a package in a worker (fx, physics) can be slow on a cold dev server or a slow machine: try once
          // more on a fresh worker with a longer deadline before calling it an endless loop.
          rpc.dispose();
          rpc = this.fresh();
          this.rpc = rpc;
          r = await rpc.request<Extracted>({ op: "extract", modules, path } satisfies Omit<ExtractRequest, never>, this.timeoutMs * RETRY_FACTOR);
        }
        if (r.ok) out.push(r.value);
        else {
          const message = r.reason === "timeout" ? `${path} took more than ${this.timeoutMs * RETRY_FACTOR} ms to load (an endless loop in a constructor or at the top of the file?); its fields are not updated` : `${path}: ${r.message}`;
          out.push({ path, schemas: [], diagnostics: [{ severity: "error", code: r.reason === "timeout" ? "script/timeout" : "script/failed", message, where: path }] });
        }
      }
    } finally {
      // The realm of this extraction is gone with its worker; the next one starts clean, on a worker that is already loading.
      rpc.dispose();
      this.rpc = null;
      this.spare = this.fresh();
      void this.spare.request({ op: "ping" });
    }
    return out;
  }

  /** Ends any running worker. */
  dispose(): void {
    this.rpc?.dispose();
    this.spare?.dispose();
    this.rpc = null;
    this.spare = null;
  }
}
