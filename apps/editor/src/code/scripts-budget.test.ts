/**
 * Budgets of Code mode (spec `editor-scripts`, R4.1): compiling a typical component with esbuild-wasm and reading its schema takes
 * at most 100 ms on a desktop, and the code editor's own work (the syntax tree of a `.grd` file, the text/AST link) is far below a
 * frame. It runs in the `perf` project, one file at a time, because it measures milliseconds.
 */
import { describe, expect, it } from "vitest";
import { parse } from "@griddle/lang";
import { buildGrdTree } from "./grd/grd-language";
import { parseSource } from "./round-trip";
import { compileAndExtract, startEsbuild, TYPICAL } from "./script-timing";
import { HUD_TEXT } from "../model/test-ops";

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

async function time(n: number, fn: () => unknown | Promise<unknown>): Promise<number> {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    await fn();
    out.push(performance.now() - t0);
  }
  return median(out);
}

describe("Code mode budgets", () => {
  it("transpile and extract the schema of a typical component: median at most 100 ms (esbuild-wasm)", async () => {
    await startEsbuild();
    await compileAndExtract("scripts/Mover.ts", TYPICAL);
    const ms = await time(15, () => compileAndExtract("scripts/Mover.ts", TYPICAL));
    console.log(`transpile + extract (esbuild-wasm, typical component): median ${ms.toFixed(1)} ms (budget 100 ms)`);
    expect(ms).toBeLessThanOrEqual(100);
  }, 60_000);

  it("the syntax tree of the reference HUD and the parse that follows an edit stay far below a frame", async () => {
    const tree = await time(40, () => buildGrdTree(HUD_TEXT));
    const reparse = await time(40, () => parseSource(HUD_TEXT));
    console.log(`.grd tree of hud.grd: median ${tree.toFixed(2)} ms; parse after an edit: ${reparse.toFixed(2)} ms (budget 4 ms each)`);
    expect(tree).toBeLessThanOrEqual(4);
    expect(reparse).toBeLessThanOrEqual(4);
    void parse;
  });

  it("a 1000-node file: the syntax tree in at most 30 ms", async () => {
    const rows = ["griddle 1", "", "palette p {", "  .  transparent", "  k  #1a1c2c", "}", "artboard Big 256x256 bg=k {"];
    for (let g = 0; g < 100; g++) {
      rows.push(`  group g${g} {`);
      for (let i = 0; i < 9; i++) rows.push(`    rect r${g}_${i} at ${i * 4},${g} size 3x3 fill=k`);
      rows.push("  }");
    }
    rows.push("}", "");
    const big = rows.join("\n");
    const ms = await time(15, () => buildGrdTree(big));
    console.log(`.grd tree of a 1000-node file: median ${ms.toFixed(2)} ms (budget 30 ms)`);
    expect(ms).toBeLessThanOrEqual(30);
  });
});
