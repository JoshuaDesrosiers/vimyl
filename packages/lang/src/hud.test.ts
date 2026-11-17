import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, parse, print, stripSpans, validate } from "./index";
import { EXAMPLE_SCRIPT_SCHEMAS } from "./test-script-schemas";

const hud = readFileSync(new URL("../../../examples/hud.grd", import.meta.url), "utf8");
const registry = createRegistry(BUILTIN_SCHEMAS, EXAMPLE_SCRIPT_SCHEMAS);

describe("examples/hud.grd", () => {
  it("parses with zero diagnostics", () => {
    const { diagnostics } = parse(hud);
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
  });

  it("validates with zero errors and zero warnings", () => {
    const { file } = parse(hud);
    expect(validate(file, registry).map(formatDiagnostic)).toEqual([]);
  });

  it("contains every declaration kind", () => {
    const { file } = parse(hud);
    const kinds = new Set(file.decls.map((d) => d.kind));
    expect([...kinds].sort()).toEqual(
      ["artboard", "machine", "nineslice", "palette", "prefab", "script", "sprite", "timeline", "viewmodel"].sort(),
    );
  });

  it("round-trips through the printer without changing the AST", () => {
    const { file } = parse(hud);
    const printed = print(file, registry);
    const again = parse(printed);
    expect(again.diagnostics).toEqual([]);
    expect(stripSpans(again.file)).toEqual(stripSpans(file));
  });

  it("prints the reference file byte-for-byte after its first canonicalization", () => {
    const first = print(parse(hud).file, registry);
    expect(print(parse(first).file, registry)).toBe(first);
  });

  it("keeps the leading comments", () => {
    const { file } = parse(hud);
    const palette = file.decls[0];
    expect(palette?.kind).toBe("palette");
    expect(palette && "comments" in palette ? palette.comments[0] : "").toContain("hud.grd: the reference scene");
  });
});
