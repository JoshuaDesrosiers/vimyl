import { defineWorkspace } from "vitest/config";

/**
 * Two vitest projects:
 *
 * - `unit`: every test file except the timing- and allocation-sensitive ones. Runs files in parallel.
 * - `perf`: allocation checks (`alloc.test.ts`), time budgets (`*-budget.test.ts`) and benchmarks.
 *   They measure heap growth, garbage collections and milliseconds, so a busy machine would make them
 *   flaky. This project runs in one forked process, one file at a time, and `pnpm test` starts it only
 *   after `unit` has finished, so nothing else competes for the CPU or the heap.
 *
 * A new package needs no change here: tests are found by pattern. Name a test `alloc.test.ts`,
 * `<something>-budget.test.ts` or `<something>.perf.test.ts` to put it in `perf`.
 */
const PERF_TESTS = ["{packages,apps}/*/src/**/alloc.test.ts", "{packages,apps}/*/src/**/*-budget.test.ts", "{packages,apps}/*/src/**/*.perf.test.ts"];
const ALL_TESTS = ["{packages,apps}/*/src/**/*.test.ts", "{packages,apps}/*/src/**/*.test.tsx"];

export default defineWorkspace([
  {
    extends: "./vitest.config.ts",
    test: {
      name: "unit",
      include: ALL_TESTS,
      exclude: ["**/node_modules/**", "**/dist/**", ...PERF_TESTS],
      benchmark: { include: [] },
    },
  },
  {
    extends: "./vitest.config.ts",
    test: {
      name: "perf",
      include: PERF_TESTS,
      exclude: ["**/node_modules/**", "**/dist/**"],
      pool: "forks",
      poolOptions: { forks: { singleFork: true, isolate: true } },
      fileParallelism: false,
      // The slowest check warms up for 20000 frames of 2000 components, three times over.
      testTimeout: 120_000,
      benchmark: { include: ["bench/**/*.bench.ts"] },
    },
  },
]);
