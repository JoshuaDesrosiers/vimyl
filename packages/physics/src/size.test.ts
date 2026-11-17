/**
 * Size budget of `@griddle/physics`: at most 6 kB min+gz, not counting the Rapier wasm, which is
 * loaded lazily and only when a scene has physics components (`quality-bar.md`).
 *
 * What counts is the code a shipped game imports (`size-entry.ts`): the world, the lazy loader,
 * `RigidBody` and the colliders. Joints, the capsule, `KinematicMover`, the debug overlay, the
 * `.grd` helpers (`usesPhysics`, settings from an artboard) and registration are tooling or
 * opt-in: a bundler leaves them out of a game that does not use them, and they are reported
 * separately. `@griddle/core`, `@griddle/lang` and the Rapier packages are external (counted in
 * their own budgets, or not at all). Measured as an ES2022 module with esbuild, minified, gzipped.
 *
 * The second half proves the wasm stays out of the entry chunk: bundled with splitting, Rapier
 * lands in chunks of its own that only a dynamic `import()` reaches.
 */
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const BUDGET_BYTES = 6 * 1024;
const here = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

async function bundle(file: string): Promise<{ min: number; gz: number; code: string }> {
  const result = await build({
    entryPoints: [here(file)],
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    write: false,
    treeShaking: true,
    logLevel: "silent",
    external: ["@griddle/core", "@griddle/lang", "@dimforge/rapier2d-compat", "@dimforge/rapier2d-deterministic-compat"],
  });
  const code = result.outputFiles[0]!.contents;
  return { min: code.length, gz: gzipSync(code, { level: 9 }).length, code: result.outputFiles[0]!.text };
}

const kb = (n: number): string => (n / 1024).toFixed(2);

describe("bundle size", () => {
  it("what a shipped game imports fits the 6 kB budget (without the wasm)", async () => {
    const { min, gz } = await bundle("./size-entry.ts");
    console.log(`@griddle/physics runtime path: ${kb(min)} kB min, ${kb(gz)} kB min+gz (budget ${kb(BUDGET_BYTES)} kB)`);
    expect(gz).toBeLessThanOrEqual(BUDGET_BYTES);
  });

  it("the whole package, tooling and opt-in components included, is reported for reference", async () => {
    const { min, gz } = await bundle("./index.ts");
    console.log(`@griddle/physics full API: ${kb(min)} kB min, ${kb(gz)} kB min+gz (joints, mover, debug overlay and .grd helpers included, not budgeted)`);
    expect(gz).toBeGreaterThan(0);
  });

  it("joints, the mover and the debug overlay are tree-shaken out of a game that does not use them", async () => {
    const { code } = await bundle("./size-entry.ts");
    expect(code).not.toContain("RevoluteJoint");
    expect(code).not.toContain("KinematicMover");
    expect(code).not.toContain("DebugLines");
    expect(code).not.toContain("usesPhysics");
  });
});

describe("the wasm is a separate, lazily loaded chunk (R1.1)", () => {
  it("bundled with splitting, Rapier lives in chunks that only a dynamic import() reaches", async () => {
    const result = await build({
      entryPoints: [here("./size-entry.ts")],
      bundle: true,
      minify: true,
      splitting: true,
      format: "esm",
      target: "es2022",
      outdir: "out",
      write: false,
      logLevel: "silent",
      external: ["@griddle/core", "@griddle/lang"],
      // The wasm is embedded as base64 text inside the Rapier package; no loader is needed beyond the default.
    });
    const files = result.outputFiles.map((f) => ({ path: f.path, size: f.contents.length, text: f.text }));
    const entry = files.find((f) => /size-entry\.js$/.test(f.path))!;
    const chunks = files.filter((f) => f !== entry);
    expect(entry).toBeDefined();
    // Rapier's chunks hold the embedded wasm: about 3 MB each. The entry holds none of it.
    const big = chunks.filter((f) => f.size > 1_000_000);
    expect(big.length).toBeGreaterThanOrEqual(2); // the standard and the deterministic builds
    expect(entry.size).toBeLessThan(40_000);
    expect(entry.text).not.toContain("AGFzbQ"); // base64 of the wasm magic number
    // The entry reaches Rapier with dynamic imports only. What it imports statically (code shared with the lazy chunks) is small and holds no wasm.
    const staticImports = [...entry.text.matchAll(/(?:^|[;}\n])\s*import\s*[^("'`]*["']([^"']+)["']/g)].map((m) => m[1]!);
    for (const spec of staticImports) {
      const target = files.find((f) => f.path.endsWith(spec.replace(/^\.\//, "")));
      if (target === undefined) continue; // an external package
      expect(target.size, spec).toBeLessThan(40_000);
      expect(target.text, spec).not.toContain("AGFzbQ");
    }
    expect(staticImports.filter((s) => /rapier/i.test(s))).toEqual([]);
    expect((entry.text.match(/import\(/g) ?? []).length).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
