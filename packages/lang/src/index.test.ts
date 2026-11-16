import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { GRD_VERSION } from "./index";

describe("@griddle/lang scaffold", () => {
  it("exposes the supported format version", () => {
    expect(GRD_VERSION).toBe(1);
  });

  it("has example .grd files to test against", () => {
    const files = readdirSync(new URL("../../../examples", import.meta.url)).filter((f) => f.endsWith(".grd"));
    expect(files.length).toBeGreaterThan(0);
  });
});
