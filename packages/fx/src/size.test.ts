/**
 * Size of `@griddle/fx`. The runtime ships fx per component (tree-shaken: `runtime-player` R1.3), so what counts is what a
 * game imports. `@griddle/core`, `@griddle/lang` and `@griddle/render` are external here (they have budgets of their own).
 * Measured as an ES2022 module with esbuild, minified, gzipped.
 */
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const here = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

async function bundle(contents: string): Promise<{ min: number; gz: number; code: string }> {
  const result = await build({
    stdin: { contents, resolveDir: here("."), loader: "ts" },
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    write: false,
    treeShaking: true,
    logLevel: "silent",
    external: ["@griddle/core", "@griddle/lang", "@griddle/render"],
  });
  const code = result.outputFiles[0]!.contents;
  return { min: code.length, gz: gzipSync(code, { level: 9 }).length, code: result.outputFiles[0]!.text };
}

const kb = (n: number): string => (n / 1024).toFixed(2);

describe("bundle size", () => {
  it("a game that flashes sprites and shakes the camera ships a small chunk", async () => {
    const { min, gz } = await bundle(`export * from "./size-entry";`);
    console.log(`@griddle/fx HitFlash + CameraShake + state: ${kb(min)} kB min, ${kb(gz)} kB min+gz`);
    expect(gz).toBeLessThanOrEqual(4 * 1024);
  });

  it("the whole package, every component and tool included, is reported and stays under 8 kB", async () => {
    const { min, gz } = await bundle(`export * from "./index";`);
    console.log(`@griddle/fx full API: ${kb(min)} kB min, ${kb(gz)} kB min+gz`);
    expect(gz).toBeLessThanOrEqual(8 * 1024);
  });

  it("each component is its own chunk of code: importing one leaves the others out", async () => {
    const lone = await bundle(`export { Scanlines } from "./scanlines";`);
    for (const other of ["DitherVignette", "PaletteLock", "ParticleBurst", "CameraFollow", "CameraTarget", "Lifetime", "DamageTrail"]) {
      expect(lone.code, other).not.toContain(other);
    }
    console.log(`@griddle/fx Scanlines alone: ${kb(lone.gz)} kB min+gz`);
    const flash = await bundle(`export { HitFlash } from "./hit-flash";`);
    expect(flash.code).not.toContain("CameraTarget");
    expect(flash.code).not.toContain("Scanlines");
  });
});

