import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as lang from "./index";
import { GRD_VERSION } from "./index";

describe("@griddle/lang package", () => {
  it("exposes the supported format version", () => {
    expect(GRD_VERSION).toBe(1);
  });

  it("has example .grd files to test against", () => {
    const files = readdirSync(new URL("../../../examples", import.meta.url)).filter((f) => f.endsWith(".grd"));
    expect(files.length).toBeGreaterThan(0);
  });

  it("exports the documented pipeline", () => {
    for (const name of ["lex", "parse", "validate", "print", "createRegistry", "applyDefaults", "stripSpans", "BUILTIN_SCHEMAS"] as const) {
      expect(lang[name], name).toBeDefined();
    }
  });

  it("runs the whole pipeline from source to canonical text", () => {
    const { file, diagnostics } = lang.parse("griddle 1\n\npalette p {\n  k #000000\n}\n");
    expect(diagnostics).toEqual([]);
    expect(lang.validate(file, lang.createRegistry(lang.BUILTIN_SCHEMAS))).toEqual([]);
    expect(lang.print(file)).toBe("griddle 1\n\npalette p {\n  k  #000000\n}\n");
  });

  it("covers every example .grd file with zero parse errors", () => {
    const dir = new URL("../../../examples/", import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".grd"))) {
      const src = lang.parse(readFileText(new URL(f, dir)));
      expect(src.diagnostics.filter((d) => d.severity === "error"), f).toEqual([]);
    }
  });
});

function readFileText(url: URL): string {
  return readFileSync(url, "utf8");
}
