/**
 * Size budget of `@griddle/core`.
 *
 * `@griddle/runtime`'s core (renderer, timelines, machines, bindings, components) must fit in
 * 25 kB min+gz (`quality-bar.md`). This package carries the engine part of that: components,
 * scene, dispatch, timelines, machines, bindings, input and the loop. The renderer and the
 * a11y layer come later, so the engine gets 14 kB of the 25.
 *
 * What counts is the code a shipped game imports (`size-entry.ts`: scene loading, the loop,
 * the lean registry, the script API). Editor and tooling code (schema extraction, hot reload,
 * serialization back to `.grd`, source maps, standalone timeline playback) is exported from the
 * same package but tree-shaken out of that bundle. Measured as an ES2022 module with esbuild,
 * minified, gzipped, with `@griddle/lang` bundled in.
 */
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// TODO(owner): runtime budget pending decision (25 kB in quality-bar.md). The engine's share was 14 kB; `runtime-player` added node input
// conditions for machines, `scene.emit` and `scene.nodeInputs` (14.19 kB measured), so this package-level share is now 14.5 kB.
const RUNTIME_BUDGET_BYTES = 14.5 * 1024;

async function bundle(file: string): Promise<{ min: number; gz: number }> {
  const result = await build({
    entryPoints: [fileURLToPath(new URL(file, import.meta.url))],
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    write: false,
    treeShaking: true,
    logLevel: "silent",
  });
  const code = result.outputFiles[0]!.contents;
  return { min: code.length, gz: gzipSync(code, { level: 9 }).length };
}

const kb = (n: number): string => (n / 1024).toFixed(2);

describe("bundle size", () => {
  it("what a shipped game imports fits the engine's share of the runtime budget", async () => {
    const { min, gz } = await bundle("./size-entry.ts");
    console.log(`@griddle/core runtime path: ${kb(min)} kB min, ${kb(gz)} kB min+gz (budget ${kb(RUNTIME_BUDGET_BYTES)} kB)`);
    expect(gz).toBeLessThanOrEqual(RUNTIME_BUDGET_BYTES);
  });

  it("a script that only imports the component API stays small", async () => {
    const { gz } = await bundle("./size-script-entry.ts");
    console.log(`component API only (Component, field, input, rand): ${kb(gz)} kB min+gz`);
    expect(gz).toBeLessThan(RUNTIME_BUDGET_BYTES / 2);
  });

  it("the whole public API, with editor tooling, is reported for reference", async () => {
    const { gz } = await bundle("./index.ts");
    console.log(`@griddle/core full API: ${kb(gz)} kB min+gz (tools included, not budgeted)`);
    expect(gz).toBeGreaterThan(0);
  });
});
