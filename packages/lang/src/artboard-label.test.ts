/** The artboard `label="..."` attribute (R7.1, added by `a11y-runtime`): parse, print, round trip, diagnostics. */
import { describe, expect, it } from "vitest";
import { parse, print, type ArtboardNode } from "./index";

const artboardOf = (src: string): ArtboardNode => {
  const { file } = parse(src);
  return file.decls.find((d): d is ArtboardNode => d.kind === "artboard")!;
};

describe("artboard label", () => {
  it("parses after bg, with escapes", () => {
    const a = artboardOf('griddle 1\nartboard Hud 96x64 label="Heads-up \\"display\\"" {\n}\n');
    expect(a.label).toBe('Heads-up "display"');
    expect(a.bg).toBeNull();
    const b = artboardOf('griddle 1\npalette p {\n  k #000000\n}\nartboard Hud 96x64 bg=k label="HUD" {\n}\n');
    expect([b.bg, b.label]).toEqual(["k", "HUD"]);
  });

  it("is null when absent and prints nothing", () => {
    const src = "griddle 1\nartboard Hud 96x64 {\n}\n";
    expect(artboardOf(src).label).toBeNull();
    expect(print(parse(src).file)).not.toContain("label");
  });

  it("prints canonically and round-trips", () => {
    const text = print(parse('griddle 1\nartboard Hud 96x64   label="A\\nB" {\n}\n').file);
    expect(text).toContain('artboard Hud 96x64 label="A\\nB" {');
    expect(artboardOf(text).label).toBe("A\nB");
    expect(print(parse(text).file)).toBe(text);
  });

  it("an unquoted label is a diagnostic with a fix, not a crash", () => {
    const { diagnostics } = parse("griddle 1\nartboard Hud 96x64 label=hud {\n}\n");
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.some((d) => /quoted label/.test(d.message))).toBe(true);
  });
});
