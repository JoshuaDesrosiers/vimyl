/**
 * The script compiler worker: esbuild-wasm, loaded once, transforms every script of a request. TypeScript compilation
 * is heavy work and runs here, never on the editor's main thread.
 */
import * as esbuild from "esbuild-wasm";
import wasmURL from "esbuild-wasm/esbuild.wasm?url";
import { compileScripts, type WorkerReply, type WorkerRequest } from "./script-build";

let ready: Promise<void> | null = null;

self.addEventListener("message", (e: MessageEvent<WorkerRequest>) => {
  const { id, files } = e.data;
  ready ??= esbuild.initialize({ wasmURL, worker: false });
  void ready
    .then(() => compileScripts(esbuild, new Map(files)))
    .catch((err: unknown): Awaited<ReturnType<typeof compileScripts>> => ({ ok: false, diagnostics: [{ severity: "error", code: "script/build-failed", message: err instanceof Error ? err.message : String(err) }] }))
    .then((result) => (self as unknown as Worker).postMessage({ id, result } satisfies WorkerReply));
});
