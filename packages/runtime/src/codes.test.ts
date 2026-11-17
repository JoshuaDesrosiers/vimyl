/** Every diagnostic code the package declares is emitted somewhere, and every code it emits is declared. */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RUNTIME_DIAGNOSTIC_CODES } from "./index";

const dir = fileURLToPath(new URL(".", import.meta.url));
const sources = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !/^(test-|size-entry)/.test(f) && f !== "index.ts");

describe("diagnostic codes", () => {
  it("the declared list and the codes in the source agree", () => {
    const found = new Set<string>();
    for (const f of sources) for (const m of readFileSync(dir + f, "utf8").matchAll(/"(runtime\/[a-z0-9-]+)"/g)) found.add(m[1]!);
    expect([...found].sort()).toEqual([...RUNTIME_DIAGNOSTIC_CODES].sort());
  });

  it("codes are unique and kebab-case under `runtime/`", () => {
    expect(new Set(RUNTIME_DIAGNOSTIC_CODES).size).toBe(RUNTIME_DIAGNOSTIC_CODES.length);
    for (const c of RUNTIME_DIAGNOSTIC_CODES) expect(c).toMatch(/^runtime\/[a-z]+(-[a-z]+)*$/);
  });
});
