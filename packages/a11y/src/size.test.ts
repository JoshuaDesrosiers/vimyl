/**
 * Size of `@griddle/a11y`. `@griddle/core`, `@griddle/fx`, `@griddle/lang` and `@griddle/render` are external here (they have
 * budgets of their own, and the flash guard and reduced-motion watcher come from `@griddle/fx`). Measured as an ES2022 module with
 * esbuild, minified, gzipped. The runtime is not asked to carry this inside the 25 kB of core + render: it is a package of its own,
 * and a game that does not use accessibility features (a pure decorative widget) leaves it out.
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
    external: ["@griddle/core", "@griddle/fx", "@griddle/lang", "@griddle/render"],
  });
  const code = result.outputFiles[0]!.contents;
  return { min: code.length, gz: gzipSync(code, { level: 9 }).length, code: result.outputFiles[0]!.text };
}

const kb = (n: number): string => (n / 1024).toFixed(2);

describe("bundle size", () => {
  it("a game that attaches accessibility ships at most 11 kB min+gz", async () => {
    const { min, gz } = await bundle(`export * from "./size-entry";`);
    console.log(`@griddle/a11y attachA11y + Accessible: ${kb(min)} kB min, ${kb(gz)} kB min+gz (budget 11 kB)`);
    expect(gz).toBeLessThanOrEqual(11 * 1024);
  });

  it("the whole package, tools included, stays under 12 kB", async () => {
    const { min, gz } = await bundle(`export * from "./index";`);
    console.log(`@griddle/a11y full API: ${kb(min)} kB min, ${kb(gz)} kB min+gz (budget 12 kB)`);
    expect(gz).toBeLessThanOrEqual(12 * 1024);
  });

  it("the parts a game that only mirrors does not need stay out: the capture helper and the high-contrast generator are separate chunks of code", async () => {
    const lone = await bundle(`export { Accessible } from "./accessible";`);
    for (const other of ["captureBinding", "griddle-a11y", "highContrast", "holdToToggle"]) expect(lone.code, other).not.toContain(other);
    console.log(`@griddle/a11y Accessible alone: ${kb(lone.gz)} kB min+gz`);
    const mirror = await bundle(`export { Mirror } from "./mirror";`);
    expect(mirror.code).not.toContain("storageKey");
    expect(mirror.code).not.toContain("griddle:");
  });

  it("the package has no dependency outside the workspace", async () => {
    const { readFileSync } = await import("node:fs");
    const pkg = JSON.parse(readFileSync(here("../package.json"), "utf8")) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["@griddle/core", "@griddle/fx", "@griddle/lang", "@griddle/render"]);
  });
});
