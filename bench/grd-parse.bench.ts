/**
 * Benchmark for `@griddle/lang` (spec `grd-language`, requirement R13.4).
 *
 * Budget: parsing a 1 MB `.grd` file takes at most 50 ms on desktop.
 * Run with `pnpm bench`. Vitest prints mean/p99 per case in the table, in milliseconds.
 */
import { bench, describe } from "vitest";
import { BUILTIN_SCHEMAS, createRegistry, lex, parse, print, validate } from "../packages/lang/src/index";
import { generateGrd } from "../packages/lang/src/test-corpus";

const source = generateGrd(1_000_000);
const registry = createRegistry(BUILTIN_SCHEMAS);

// Fail loudly if the corpus stops being a valid 1 MB file; a benchmark of garbage proves nothing.
const check = parse(source);
if (source.length < 1_000_000 || check.diagnostics.length > 0) {
  throw new Error(`bench corpus is invalid: ${source.length} chars, ${check.diagnostics.length} diagnostics`);
}
const { file } = check;
const canonical = print(file, registry);

describe(`grd-parse (${(source.length / 1e6).toFixed(2)} MB source, budget: parse <= 50 ms)`, () => {
  bench("lex", () => {
    lex(source);
  });
  bench("parse (lex + parse)", () => {
    parse(source);
  });
  bench("validate", () => {
    validate(file, registry);
  });
  bench("print", () => {
    print(file, registry);
  });
  bench("parse canonical output", () => {
    parse(canonical);
  });
});
