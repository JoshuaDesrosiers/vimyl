/**
 * Benchmarks for the editor's model (spec `editor-shell`, R9; `quality-bar.md`: editor input-to-paint <= 16 ms).
 *
 * The budgets are per interaction on a 1000-node artboard, the size the hierarchy is virtualized for:
 *
 * - one drag step (`setProp` of `at`) through `applyOps`, <= 1 ms;
 * - the hierarchy's flattened rows, <= 1 ms (recomputed when the document changes);
 * - the printed text of the file, <= 10 ms (autosave and the code view, off the input path).
 *
 * Run with `pnpm bench`. Vitest prints mean/p99 per case in the table, in milliseconds.
 */
import { bench, describe } from "vitest";
import { BUILTIN_SCHEMAS, createRegistry, parse, print } from "../packages/lang/src/index";
import { flattenRows } from "../apps/editor/src/panels/hierarchy-model";
import { applyOps, type Op } from "../apps/editor/src/model/ops";

const registry = createRegistry(BUILTIN_SCHEMAS);

function bigSource(nodes: number): string {
  const rows: string[] = ["griddle 1", "", "palette p {", "  .  transparent", "  k  #1a1c2c", "  w  #f4f4f4", "}", ""];
  rows.push("artboard Big 256x256 bg=k {");
  for (let g = 0; g < nodes / 10; g++) {
    rows.push(`  group g${g} {`);
    for (let i = 0; i < 9; i++) rows.push(`    rect r${g}_${i} at ${i * 4},${g % 200} size 3x3 fill=w`);
    rows.push("  }");
  }
  rows.push("}", "");
  return rows.join("\n");
}

const source = bigSource(1000);
const parsed = parse(source);
if (parsed.diagnostics.some((d) => d.severity === "error")) throw new Error(`bench corpus is invalid: ${parsed.diagnostics[0]?.message}`);
const file = parsed.file;
const none: ReadonlySet<string> = new Set();
let step = 0;

describe("editor model (1000-node artboard)", () => {
  bench("drag step: applyOps(setProp at) (budget <= 1 ms)", () => {
    step++;
    const op: Op = { t: "setProp", node: { owner: "Big", id: "r40_3" }, key: "at", value: { t: "vec", x: step % 200, y: (step >> 3) % 200 } };
    if (applyOps(file, [op], { registry }) === null) throw new Error("op failed");
  });
  bench("hierarchy rows: flattenRows (budget <= 1 ms)", () => {
    if (flattenRows(file, "Big", none).length < 1000) throw new Error("rows missing");
  });
  bench("print the file (budget <= 10 ms)", () => {
    print(file, registry);
  });
});
