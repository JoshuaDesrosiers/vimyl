/**
 * Benchmarks of Code mode (spec `editor-scripts`, R4.1): what happens after a script is saved and after the `.grd` text changes.
 *
 * - transpile (esbuild-wasm) and extract the schema of a typical component, <= 100 ms;
 * - the syntax tree of the reference HUD and of a 1000-node file, <= 4 ms and <= 30 ms;
 * - the parse that follows an edit of the `.grd` text, <= 4 ms for the reference HUD.
 *
 * Run with `pnpm bench`.
 */
import { readFileSync } from "node:fs";
import { bench, describe } from "vitest";
import { buildGrdTree } from "../apps/editor/src/code/grd/grd-language";
import { parseSource } from "../apps/editor/src/code/round-trip";
import { compileAndExtract, startEsbuild, TYPICAL } from "../apps/editor/src/code/script-timing";

const hud = readFileSync(new URL("../examples/hud.grd", import.meta.url), "utf8");
const rows = ["griddle 1", "", "palette p {", "  .  transparent", "  k  #1a1c2c", "}", "artboard Big 256x256 bg=k {"];
for (let g = 0; g < 100; g++) {
  rows.push(`  group g${g} {`);
  for (let i = 0; i < 9; i++) rows.push(`    rect r${g}_${i} at ${i * 4},${g} size 3x3 fill=k`);
  rows.push("  }");
}
rows.push("}", "");
const big = rows.join("\n");

await startEsbuild();

describe("Code mode", () => {
  bench("transpile + extract a typical component, esbuild-wasm (budget <= 100 ms)", async () => {
    await compileAndExtract("scripts/Mover.ts", TYPICAL);
  });
  bench("syntax tree of hud.grd (budget <= 4 ms)", () => {
    buildGrdTree(hud);
  });
  bench("syntax tree of a 1000-node file (budget <= 30 ms)", () => {
    buildGrdTree(big);
  });
  bench("parse after an edit of hud.grd (budget <= 4 ms)", () => {
    parseSource(hud);
  });
});
