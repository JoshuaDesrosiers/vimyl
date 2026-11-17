/**
 * Node side of the runtime e2e tests: compiles the demo scenes to binary bundles, exactly as an exporter does. The spec bundles
 * this file with esbuild for Node, runs it, and serves what it returns to the browser as `.grdb` files.
 */
import { encodeBundle } from "../../packages/runtime/src/bundle";
import { compileSource } from "../../packages/runtime/src/source";
import { DEMO, PLAIN } from "./demo-scene";

function bytesOf(source: string): Uint8Array {
  const r = compileSource(source);
  if (!r.ok) throw new Error(r.diagnostics.map((d) => `${d.span.line}:${d.span.col} ${d.message}`).join("\n"));
  return encodeBundle(r.bundle);
}

/** The compiled scenes by file name. */
export const bundles: Record<string, Uint8Array> = { "demo.grdb": bytesOf(DEMO), "plain.grdb": bytesOf(PLAIN) };

/** `.grd` source served as text, to run the development path in a browser. */
export const sources: Record<string, string> = { "demo.grd": DEMO };
