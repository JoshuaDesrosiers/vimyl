/**
 * Size of `@griddle/runtime` and every piece it loads (spec `runtime-player` task 9, R6.1).
 *
 * Every optional piece of the player is a dynamic `import()` (`chunks.ts`), so it is a download of its own. This test measures
 * each piece the way the other packages do, as an ES2022 module with esbuild, minified, gzipped:
 *
 * - `entry`: `size-entry.ts` (what a shipped game imports) with the dynamic imports left external. This is what
 *   `quality-bar.md` calls the "core runtime (renderer, timelines, machines, bindings, components)": engine, renderer and the
 *   player glue (loading, fit, API).
 * - each lazy piece on its own, with `@griddle/core`, `@griddle/lang` and `@griddle/render` external (they are in the entry):
 *   accessibility, the fx state and each fx component on top of it, the physics base and each physics component on top of it,
 *   and the `.grd` compiler (only `.grd` source reaches it; a precompiled bundle never does).
 *
 * It prints the table, and asserts the totals against {@link BUDGET}. Rapier's wasm is a separate download and not counted.
 *
 * The budgets of `quality-bar.md` (owner decision 2026-11-17): the runtime entry (core, render, player) is at most 40 kB
 * min+gz, and the lazy accessibility layer at most 12 kB. The other pieces keep the measured value plus 5% headroom.
 */
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const here = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

/** `quality-bar.md` for the entry and the accessibility layer; the other values are measured on this code base (see the table this test prints), plus 5%. */
const BUDGET = {
  /** The code every player loads first: core engine + renderer + player. 40 kB min+gz. */
  entryBytes: 40 * 1024,
  /** The lazy accessibility layer (`attachA11y` + `Accessible`). 12 kB min+gz. */
  a11yBytes: 12 * 1024,
  /** Every piece summed (entry, accessibility, all fx, all physics components, the `.grd` compiler), wasm excluded. */
  allBytes: Math.ceil(87_831 * 1.05),
  /** `<griddle-player>` on top of the entry. */
  // Measured as the difference of two gzipped bundles, so it moves a little when the entry changes (1213 B after clipping masks).
  elementBytes: Math.ceil(1_215 * 1.05),
} as const;

const SHARED = ["@griddle/core", "@griddle/lang", "@griddle/render", "@dimforge/*"];

async function bundle(contents: string, external: string[], plugins: { name: string; setup(b: import("esbuild").PluginBuild): void }[] = []): Promise<{ min: number; gz: number; text: string }> {
  const result = await build({
    stdin: { contents, resolveDir: here("."), loader: "ts" },
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    write: false,
    treeShaking: true,
    logLevel: "silent",
    external,
    plugins,
  });
  const out = result.outputFiles[0]!;
  return { min: out.contents.length, gz: gzipSync(out.contents, { level: 9 }).length, text: out.text };
}

/** Leaves the player's own dynamic imports out, so the entry is what loads before anything optional. */
const LAZY = {
  name: "lazy",
  setup(b: import("esbuild").PluginBuild): void {
    b.onResolve({ filter: /^(@griddle\/(fx|physics|a11y)\/|\.\/source$)/ }, (a) => ({ path: a.path, external: true }));
  },
};

const FX = ["hit-flash", "particle-burst", "lifetime", "sine-motion", "camera", "camera-follow", "camera-shake", "scanlines", "dither-vignette", "palette-lock", "outline"] as const;
const PHYSICS = ["rigid-body", "box-collider", "circle-collider", "capsule-collider", "fixed-joint", "revolute-joint", "prismatic-joint", "rope-joint", "kinematic-mover"] as const;

const all = (names: readonly string[], pkg: string): string => names.map((n) => `export * as m_${n.replace(/-/g, "_")} from "@griddle/${pkg}/${n}";`).join("\n");
const kb = (n: number): string => (n / 1024).toFixed(2).padStart(6);

interface Row {
  name: string;
  gz: number;
  min: number;
}

interface Measured {
  rows: Row[];
  entry: number;
  a11y: number;
  total: number;
  text: string;
}

let measured: Promise<Measured> | null = null;

function measureAll(): Promise<Measured> {
  measured ??= (async (): Promise<Measured> => {
    const rows: Row[] = [];
    const add = (name: string, m: { gz: number; min: number }, base = { gz: 0, min: 0 }): number => {
      rows.push({ name, gz: m.gz - base.gz, min: m.min - base.min });
      return m.gz - base.gz;
    };

    const entry = await bundle(`export * from "./size-entry";`, ["@dimforge/*"], [LAZY]);
    add("entry: engine + renderer + player", entry);

    const a11y = await bundle(`export { attachA11y } from "@griddle/a11y/attach"; export { Accessible } from "@griddle/a11y/accessible"; export { browserCanvas } from "@griddle/a11y/dom";`, [...SHARED, "@griddle/fx", "@griddle/fx/*"]);
    add("a11y: attachA11y + Accessible", a11y);

    const fxBase = await bundle(`export { fxOf } from "@griddle/fx/state";`, SHARED);
    add("fx: shared state (fxOf, particles, guards)", fxBase);
    for (const n of FX) {
      const m = await bundle(`export { fxOf } from "@griddle/fx/state"; export * from "@griddle/fx/${n}";`, SHARED);
      add(`  fx/${n}`, m, fxBase);
    }

    const physBase = await bundle(`export { loadSceneWithPhysics } from "@griddle/physics/load";`, SHARED);
    add("physics: world + loader", physBase);
    for (const n of PHYSICS) {
      const m = await bundle(`export { loadSceneWithPhysics } from "@griddle/physics/load"; export * from "@griddle/physics/${n}";`, SHARED);
      add(`  physics/${n}`, m, physBase);
    }

    const compiler = await bundle(`export * from "./source";`, SHARED.filter((s) => s !== "@griddle/lang"));
    add(".grd compiler (parser, validator, asset builder), dev only", compiler);

    const element = await bundle(`export * from "./element";`, ["@dimforge/*"], [LAZY]);
    rows.push({ name: "<griddle-player> on top of the entry", gz: element.gz - entry.gz, min: element.min - entry.min });

    const total = rows.filter((r) => !r.name.startsWith("<griddle-player>")).reduce((n, r) => n + r.gz, 0);
    return { rows, entry: entry.gz, a11y: a11y.gz, total, text: entry.text };
  })();
  return measured;
}

describe("bundle size", () => {
  it("measures the entry and every piece, and holds the totals to the budget", async () => {
    const m = await measureAll();
    const lines = m.rows.map((r) => `  ${kb(r.gz)} kB gz  ${kb(r.min)} kB min  ${r.name}`);
    console.log(
      [
        "@griddle/runtime pieces (each its own download; Rapier wasm excluded; `+` rows are increments over the row above that is not indented):",
        ...lines,
        `  entry (engine + renderer + player):  ${kb(m.entry)} kB min+gz (${m.entry} B)   budget ${kb(BUDGET.entryBytes)} kB   (quality-bar.md: 40.00 kB)`,
        `  a11y layer (lazy):                   ${kb(m.a11y)} kB min+gz (${m.a11y} B)   budget ${kb(BUDGET.a11yBytes)} kB   (quality-bar.md: 12.00 kB)`,
        `  every piece summed:                  ${kb(m.total)} kB min+gz (${m.total} B)   budget ${kb(BUDGET.allBytes)} kB`,
      ].join("\n"),
    );
    expect(m.entry).toBeLessThanOrEqual(BUDGET.entryBytes);
    expect(m.a11y).toBeLessThanOrEqual(BUDGET.a11yBytes);
    expect(m.total).toBeLessThanOrEqual(BUDGET.allBytes);
  }, 120_000);

  it("what is optional is not in the entry: no physics, fx, accessibility, parser or validator", async () => {
    const m = await measureAll();
    for (const marker of ["physics/load-failed", "fx/unknown-color", "griddle-a11y", "parse/expected-token", "grd/machine-initial", "render/palette-too-large"]) {
      expect(m.text, marker).not.toContain(marker);
    }
  }, 120_000);

  it("one fx component costs a fraction of the fx package, so loading per component pays", async () => {
    const m = await measureAll();
    const fx = m.rows.filter((r) => r.name.startsWith("  fx/"));
    const sum = fx.reduce((n, r) => n + r.gz, 0);
    const hit = m.rows.find((r) => r.name === "  fx/hit-flash")!;
    expect(fx).toHaveLength(FX.length);
    expect(hit.gz).toBeLessThan(sum / 4);
  }, 120_000);

  it("the web component adds only its own code on top of the player", async () => {
    const m = await measureAll();
    const element = m.rows.find((r) => r.name.startsWith("<griddle-player>"))!;
    expect(element.gz).toBeLessThanOrEqual(BUDGET.elementBytes);
  }, 120_000);

  it("the package depends on workspace packages only", async () => {
    const { readFileSync } = await import("node:fs");
    const pkg = JSON.parse(readFileSync(here("../package.json"), "utf8")) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["@griddle/a11y", "@griddle/core", "@griddle/fx", "@griddle/lang", "@griddle/physics", "@griddle/render"]);
  });
});
