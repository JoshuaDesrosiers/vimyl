/**
 * Size budget of `@griddle/render`.
 *
 * `@griddle/runtime`'s core (renderer, timelines, machines, bindings, components) must fit in
 * 25 kB min+gz (`quality-bar.md`). `@griddle/core` takes 14 kB of that (see its `size.test.ts`),
 * so the renderer gets the remaining 11 kB.
 *
 * What counts is the code a shipped game imports (`size-entry.ts`): both backends, the shaders,
 * the four built-in post passes, the scene renderer, the assets and the layout math. Asset
 * building from `.grd` (`buildAssetsData`) is tooling and is tree-shaken out. `@griddle/core` and
 * `@griddle/lang` are external: they are counted in their own budgets. Measured as an ES2022
 * module with esbuild, minified, gzipped.
 */
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const RENDER_BUDGET_BYTES = 11 * 1024;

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
    external: ["@griddle/core", "@griddle/lang"],
  });
  const code = result.outputFiles[0]!.contents;
  return { min: code.length, gz: gzipSync(code, { level: 9 }).length };
}

const kb = (n: number): string => (n / 1024).toFixed(2);

describe("bundle size", () => {
  it("what a shipped game imports fits the renderer's share of the runtime budget", async () => {
    const { min, gz } = await bundle("./size-entry.ts");
    console.log(`@griddle/render runtime path: ${kb(min)} kB min, ${kb(gz)} kB min+gz (budget ${kb(RENDER_BUDGET_BYTES)} kB)`);
    expect(gz).toBeLessThanOrEqual(RENDER_BUDGET_BYTES);
  });

  it("asset building from .grd is tooling and stays out of the runtime path", async () => {
    const code = await build({
      entryPoints: [fileURLToPath(new URL("./size-entry.ts", import.meta.url))],
      bundle: true,
      minify: true,
      format: "esm",
      write: false,
      external: ["@griddle/core", "@griddle/lang"],
      logLevel: "silent",
    });
    expect(code.outputFiles[0]!.text).not.toContain("render/palette-too-large");
  });

  it("the whole package, with tooling, is reported for reference", async () => {
    const { gz } = await bundle("./index.ts");
    console.log(`@griddle/render full API: ${kb(gz)} kB min+gz (tooling included, not budgeted)`);
    expect(gz).toBeGreaterThan(0);
  });
});
