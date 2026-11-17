import { describe, expect, it } from "vitest";
import { BUILTIN_SCHEMAS, createRegistry, parse, print, stripSpans, validate } from "./index";
import { generateGrd } from "./test-corpus";

/**
 * Regression guard for R13.4. The exact budget (1 MB in at most 50 ms on desktop) is measured
 * by `pnpm bench`, which reports mean and p99. This test runs inside the parallel unit-test
 * suite, where CPU contention adds noise, so it allows twice the budget on the median.
 */
describe("parse performance (R13.4)", () => {
  const source = generateGrd(1_000_000);

  it("generates a valid 1 MB corpus", () => {
    expect(source.length).toBeGreaterThanOrEqual(1_000_000);
    const { file, diagnostics } = parse(source);
    expect(diagnostics).toEqual([]);
    const registry = createRegistry(BUILTIN_SCHEMAS);
    expect(validate(file, registry).filter((d) => d.severity === "error")).toEqual([]);
    expect(file.decls.length).toBeGreaterThan(500);
  });

  it("round-trips the large corpus", () => {
    const { file } = parse(source);
    const printed = print(file);
    expect(stripSpans(parse(printed).file)).toEqual(stripSpans(file));
  });

  it("parses 1 MB with a median under twice the 50 ms budget", () => {
    for (let i = 0; i < 5; i++) parse(source);
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now();
      parse(source);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = times[times.length >> 1]!;
    expect(median).toBeLessThan(100);
  });
});
