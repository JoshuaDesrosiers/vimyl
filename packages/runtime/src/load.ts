/**
 * `load()`: anything the player can be given, turned into a {@link GriddleBundle} or a list of diagnostics.
 *
 * - a `GriddleBundle` object or the bytes of its binary container: checked for shape, nothing is parsed or validated;
 * - `.grd` text: parsed and validated by the development compiler, which is imported only now (`source.ts`);
 * - a URL (a string that is not `.grd` text, or a `URL`): fetched, then treated as one of the above by its content.
 *
 * It never rejects. Every failure is `{ ok: false, diagnostics }`.
 */
import { diag, normalizeScriptPath, ZERO_SPAN, type Diagnostic } from "@griddle/lang";
import { checkBundle, decodeBundle, isBundleBytes, type GriddleBundle } from "./bundle";
import { loadSourceCompiler } from "./chunks";
import type { ScriptModules } from "./source";

/** What `load` and `mount` accept. */
export type LoadInput = string | URL | GriddleBundle | Uint8Array | ArrayBuffer;

/** Options of {@link load}. */
export interface LoadOptions {
  /** Script modules by specifier, used to check `.grd` source against the components' `@field`s. */
  scripts?: ScriptModules;
  /**
   * Imports a script module `scripts` does not have (usually `(s) => import(s)` with a path your bundler can see). `load` calls it
   * for each `script "..."` line of `.grd` source, and `mount` for each script component of a bundle.
   */
  importScript?: (specifier: string) => Promise<Readonly<Record<string, unknown>>>;
  /** Replaces the global `fetch` (a custom loader, a test). */
  fetch?: (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;
}

/** What {@link load} returns. `fromSource` is true when the input was `.grd` text (the player then runs in dev mode). */
export type LoadResult =
  | { ok: true; bundle: GriddleBundle; diagnostics: Diagnostic[]; fromSource: boolean }
  | { ok: false; diagnostics: Diagnostic[] };

const failure = (code: string, message: string, hint?: string): LoadResult => ({ ok: false, diagnostics: [diag("error", code, message, ZERO_SPAN, hint)] });

/**
 * Whether a string is `.grd` text (true) or a URL (false): text has a line break, or starts with a comment or the
 * `griddle <version>` header.
 *
 * @example
 * looksLikeSource("griddle 1\npalette p { }"); // true
 * looksLikeSource("./hud.grd"); // false
 */
export function looksLikeSource(s: string): boolean {
  return s.includes("\n") || /^\s*(?:\/\/|griddle\s)/.test(s);
}

async function fromSource(text: string, options: LoadOptions): Promise<LoadResult> {
  let compiler: typeof import("./source");
  try {
    compiler = (await loadSourceCompiler()) as typeof import("./source");
  } catch (e) {
    return failure("runtime/load-failed", `the .grd compiler could not be loaded: ${message(e)}`, "ship a precompiled bundle, or serve the compiler chunk");
  }
  const scripts: Record<string, Readonly<Record<string, unknown>>> = { ...options.scripts };
  const notes: Diagnostic[] = [];
  if (options.importScript !== undefined) {
    for (const m of text.matchAll(/^[ \t]*script[ \t]+"([^"\n]*)"/gm)) {
      const spec = m[1]!;
      if (scripts[spec] !== undefined || scripts[normalizeScriptPath(spec)] !== undefined) continue;
      try {
        scripts[spec] = await options.importScript(spec);
      } catch (e) {
        notes.push(diag("warning", "runtime/script-failed", `script "${spec}" could not be imported: ${message(e)}`, ZERO_SPAN));
      }
    }
  }
  const result = compiler.compileSource(text, { scripts });
  return result.ok ? { ok: true, bundle: result.bundle, diagnostics: [...notes, ...result.diagnostics], fromSource: true } : { ok: false, diagnostics: [...notes, ...result.diagnostics] };
}

function fromBytes(bytes: Uint8Array, options: LoadOptions): Promise<LoadResult> | LoadResult {
  if (isBundleBytes(bytes)) {
    const r = decodeBundle(bytes);
    return r.ok ? { ok: true, bundle: r.bundle, diagnostics: [], fromSource: false } : r;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return failure("runtime/bundle-format", "this is neither a Griddle bundle nor UTF-8 .grd text");
  }
  return fromSource(text, options);
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function fromUrl(url: string, options: LoadOptions): Promise<LoadResult> {
  const doFetch = options.fetch ?? (typeof fetch === "function" ? (u: string) => fetch(u) : null);
  if (doFetch === null) return failure("runtime/load-failed", `cannot load "${url}": this environment has no fetch`, "pass the source text or a bundle instead of a URL");
  try {
    const res = await doFetch(url);
    if (!res.ok) return failure("runtime/load-failed", `cannot load "${url}": the server answered ${res.status}`);
    return await fromBytes(new Uint8Array(await res.arrayBuffer()), options);
  } catch (e) {
    return failure("runtime/load-failed", `cannot load "${url}": ${message(e)}`, "check the address and that the file is served with CORS headers if it is on another origin");
  }
}

/**
 * Loads a project.
 *
 * @example
 * const r = await load("./hud.grdb");
 * if (!r.ok) console.error(r.diagnostics.map(formatDiagnostic).join("\n"));
 * else await mount(container, r.bundle);
 */
export async function load(input: LoadInput, options: LoadOptions = {}): Promise<LoadResult> {
  try {
    if (typeof input === "string") return looksLikeSource(input) ? await fromSource(input, options) : await fromUrl(input, options);
    if (input instanceof URL) return await fromUrl(input.href, options);
    if (input instanceof Uint8Array) return await fromBytes(input, options);
    if (input instanceof ArrayBuffer) return await fromBytes(new Uint8Array(input), options);
    const r = checkBundle(input);
    return r.ok ? { ok: true, bundle: r.bundle, diagnostics: [], fromSource: false } : r;
  } catch (e) {
    // Nothing above should throw; this keeps the promise from ever rejecting if something unforeseen does.
    return failure("runtime/load-failed", `loading failed: ${message(e)}`);
  }
}
