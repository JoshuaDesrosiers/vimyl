/**
 * Bitmap fonts and text options in the language (`size=<int>` and `font=<name>` on text nodes, the `font` declaration).
 * The round trip over arbitrary ASTs is in `properties.test.ts`, which draws fonts and text options from `test-arbitraries.ts`.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { BUILTIN_SCHEMAS } from "./builtin-schemas";
import type { FontNode, SceneNode } from "./ast";
import { stripSpans } from "./ast";
import { formatDiagnostic } from "./diagnostics";
import { parse } from "./parser";
import { print } from "./printer";
import { createRegistry } from "./schema";
import { validate } from "./validator";

const H = "griddle 1\n";
const REG = createRegistry(BUILTIN_SCHEMAS);
const PAL = `palette p {\n  .  transparent\n  k  #000000\n  w  #ffffff\n}\n`;
const BIG = `font big 3x2 palette=p advance=5 {\n  // the letter A\n  --- "A"\n  .w.\n  www\n  --- "}"\n  w..\n  .ww\n}\n`;

const problems = (src: string): string[] => {
  const { file, diagnostics } = parse(src);
  return [...diagnostics, ...validate(file, REG)].map(formatDiagnostic);
};

describe("text options: size and font", () => {
  const text = (opts: string): SceneNode => {
    const { file, diagnostics } = parse(`${H}artboard A 8x8 {\n  text t at 1,2 "hi" ${opts}\n}\n`);
    expect(diagnostics).toEqual([]);
    const a = file.decls[0]!;
    if (a.kind !== "artboard") throw new Error("artboard expected");
    return a.nodes[0]!;
  };

  it("parses size=<int> and font=<name> in any order beside color, align and bind", () => {
    const n = text('size=3 font=big color=w align center bind P.n');
    expect(n.props.size).toEqual({ t: "num", v: 3 });
    expect(n.props.font).toEqual({ t: "ident", v: "big" });
    expect(n.props.color).toEqual({ t: "ident", v: "w" });
    expect(n.props.align).toEqual({ t: "ident", v: "center" });
    expect(n.bind).not.toBeNull();
    const m = text("font=big");
    expect(m.props.size).toBeUndefined();
    expect(m.props.font).toEqual({ t: "ident", v: "big" });
  });

  it("prints them after color, in the canonical order font then size", () => {
    const src = `${H}artboard A 8x8 {\n  text t at 1,2 "hi" align center color=w font=big size=2 bind P.n\n}\n`;
    const { file } = parse(src);
    expect(print(file)).toContain('text t at 1,2 "hi" align center color=w font=big size=2 bind P.n');
    expect(print(parse(print(file)).file)).toBe(print(file));
  });

  it("a size that is not a number is a syntax error with a hint", () => {
    const { diagnostics } = parse(`${H}artboard A 8x8 {\n  text t size=big\n}\n`);
    expect(diagnostics.some((d) => d.code === "parse/expected-token" && d.message.includes("whole number"))).toBe(true);
  });

  it("`size` of a rect is still the WxH form", () => {
    const { file, diagnostics } = parse(`${H}artboard A 8x8 {\n  rect r at 0,0 size 4x2 fill=k\n  text t size=2\n}\n`);
    expect(diagnostics).toEqual([]);
    const a = file.decls[0]!;
    if (a.kind !== "artboard") throw new Error("artboard expected");
    expect(a.nodes[0]!.props.size).toEqual({ t: "vec", x: 4, y: 2 });
    expect(a.nodes[1]!.props.size).toEqual({ t: "num", v: 2 });
  });

  it("validates the size (a whole number from 1 to 8) and the font name", () => {
    const art = (opts: string): string => `${H}${PAL}${BIG}artboard A 8x8 {\n  text t at 1,2 "hi" ${opts}\n}\n`;
    expect(problems(art("size=1"))).toEqual([]);
    expect(problems(art("size=8 font=big"))).toEqual([]);
    expect(problems(art("font=mite size=2"))).toEqual([]);
    expect(problems(art("size=9")).join("\n")).toContain("grd/text-size");
    expect(problems(art("size=0")).join("\n")).toContain("grd/text-size");
    expect(problems(art("size=1.5")).join("\n")).toContain("grd/text-size");
    const unknown = problems(art("font=huge")).join("\n");
    expect(unknown).toContain("grd/unknown-font");
    expect(unknown).toContain("big");
  });
});

describe("font declaration", () => {
  const font = (src: string): FontNode => {
    const { file, diagnostics } = parse(src);
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
    const d = file.decls.find((x) => x.kind === "font");
    if (d === undefined || d.kind !== "font") throw new Error("font expected");
    return d;
  };

  it("parses the header, the quoted glyph labels, the rows and the comments", () => {
    const f = font(`${H}${PAL}${BIG}`);
    expect(f).toMatchObject({ name: "big", width: 3, height: 2, palette: "p", advance: 5 });
    expect(f.glyphs.map((g) => g.char)).toEqual(["A", "}"]);
    expect(f.glyphs[0]!.rows).toEqual([".w.", "www"]);
    expect(f.glyphs[1]!.rows).toEqual(["w..", ".ww"]);
    expect(f.glyphs[0]!.comments).toEqual([" the letter A"]);
  });

  it("round-trips: print gives canonical text that parses to the same AST", () => {
    const { file } = parse(`${H}${PAL}${BIG}`);
    const text = print(file);
    expect(text).toContain('font big 3x2 palette=p advance=5 {\n  // the letter A\n  --- "A"\n  .w.\n  www\n  --- "}"\n  w..\n  .ww\n}');
    expect(stripSpans(parse(text).file)).toEqual(stripSpans(file));
    expect(print(parse(text).file)).toBe(text);
  });

  it("quotes the glyph char: a quote and a backslash survive", () => {
    const src = `${H}font f 2x1 {\n  --- "\\""\n  ww\n  --- "\\\\"\n  w.\n}\n`;
    const f = font(src);
    expect(f.glyphs.map((g) => g.char)).toEqual(['"', "\\"]);
    expect(print(parse(print(parse(src).file)).file)).toBe(print(parse(src).file));
  });

  it("reports rows with no glyph line, a glyph with no character and an unquoted character", () => {
    const codes = (src: string): string[] => parse(src).diagnostics.map((d) => d.code);
    expect(codes(`${H}font f 2x1 {\n  ww\n}\n`)).toContain("parse/missing-part");
    expect(codes(`${H}font f 2x1 {\n  ---\n  ww\n}\n`)).toContain("parse/missing-part");
    expect(codes(`${H}font f 2x1 {\n  --- A\n  ww\n}\n`)).toContain("parse/expected-token");
    expect(codes(`${H}font f {\n  --- "A"\n  ww\n}\n`)).toContain("parse/expected-token");
  });

  it("an unclosed font ends at the next declaration, which still parses", () => {
    const { file, diagnostics } = parse(`${H}font f 2x1 {\n  --- "A"\n  ww\nsprite s 1x1 {\n  k\n}\n`);
    expect(diagnostics.some((d) => d.code === "parse/unclosed-block")).toBe(true);
    expect(file.decls.map((d) => d.kind)).toEqual(["font", "sprite"]);
  });

  it("validates a good font with no diagnostics, with and without a palette", () => {
    expect(problems(`${H}${PAL}${BIG}`)).toEqual([]);
    expect(problems(`${H}font plain 2x1 {\n  --- "A"\n  w.\n}\n`)).toEqual([]);
  });

  it("a glyph pixel outside the palette is named, once", () => {
    const out = problems(`${H}${PAL}font f 3x1 palette=p {\n  --- "A"\n  .q.\n  --- "B"\n  qq.\n}\n`);
    expect(out.filter((l) => l.includes("grd/char-not-in-palette"))).toHaveLength(1);
  });

  it("the names of fonts are snake_case and `mite` is the built-in one", () => {
    expect(problems(`${H}font BigFont 1x1 {\n  --- "A"\n  w\n}\n`).join("\n")).toContain("grd/naming");
    expect(problems(`${H}font mite 1x1 {\n  --- "A"\n  w\n}\n`).join("\n")).toContain("grd/font-reserved");
  });

  it("never throws on damaged font sources (property)", () => {
    const base = `${H}${PAL}${BIG}`;
    fc.assert(
      fc.property(fc.integer({ min: 0, max: base.length }), fc.integer({ min: 0, max: 8 }), fc.string({ maxLength: 3 }), (at, cut, ins) => {
        const damaged = base.slice(0, at) + ins + base.slice(at + cut);
        const r = parse(damaged);
        validate(r.file, REG);
        print(r.file);
      }),
      { numRuns: 300 },
    );
  });
});
