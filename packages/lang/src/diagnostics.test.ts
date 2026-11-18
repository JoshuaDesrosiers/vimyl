import { describe, expect, it } from "vitest";
import { BUILTIN_SCHEMAS } from "./builtin-schemas";
import { DIAGNOSTIC_CODES, formatDiagnostic, hasErrors, type Diagnostic } from "./diagnostics";
import { parse } from "./parser";
import { createRegistry, type ComponentSchema } from "./schema";
import { EXAMPLE_SCRIPT_SCHEMAS } from "./test-script-schemas";
import { validate } from "./validator";

/** A component with one field of every type, for field-check tests. */
const PROBE: ComponentSchema = {
  type: "Probe",
  category: "Test",
  source: "builtin",
  fields: [
    { key: "n", type: "number", default: { t: "num", v: 1 }, min: 0, max: 10 },
    { key: "i", type: "int", default: { t: "num", v: 2 } },
    { key: "b", type: "bool", default: { t: "bool", v: false } },
    { key: "t", type: "text", default: { t: "str", v: "" } },
    { key: "e", type: "enum", default: { t: "ident", v: "a" }, options: ["a", "b"] },
    { key: "c", type: "color", default: { t: "ident", v: "k" } },
    { key: "nd", type: "node", default: { t: "ident", v: "g" } },
    { key: "pf", type: "prefab", default: { t: "ident", v: "P" } },
    { key: "d", type: "data", default: { t: "ident", v: "V" } },
    { key: "as", type: "asset", default: { t: "str", v: "" } },
    { key: "v", type: "vec2", default: { t: "vec", x: 0, y: 0 } },
    { key: "l", type: "list", of: "int", min: 0, default: { t: "list", items: [] } },
  ],
};

const REG = createRegistry(BUILTIN_SCHEMAS, EXAMPLE_SCRIPT_SCHEMAS, [PROBE]);

/** Everything a tool would report: lexical, syntax and semantic diagnostics. */
function analyze(src: string, registry = REG): Diagnostic[] {
  const { file, diagnostics } = parse(src);
  return [...diagnostics, ...validate(file, registry)];
}

/** Removes the `«` marker and returns the 1-based line and column it pointed at. */
function mark(src: string): { text: string; line: number; col: number } {
  const i = src.indexOf("«");
  if (i < 0) throw new Error("missing « marker");
  const before = src.slice(0, i);
  const line = before.split("\n").length;
  const col = i - (before.lastIndexOf("\n") + 1) + 1;
  return { text: before + src.slice(i + 1), line, col };
}

const H = "griddle 1\n";
const PRE = `${H}palette p {
  . transparent
  k #000000
  w #ffffff
}
sprite s 2x2 palette=p {
  kw
  wk
}
viewmodel V {
  hp: number = 5
  name: text = "x"
  t: trigger
}
prefab P: s {
}
`;
const ART = (body: string): string => `${PRE}artboard A 8x8 {\n  group g\n${body}\n}\n`;
const TL = (body: string): string => `${ART("")}timeline t 4f fps=8 {\n${body}\n}\n`;
const MACHINE = (body: string): string => `${PRE}machine M {\n${body}\n}\n`;
const PROBE_ON = (fields: string): string => ART(`  group h {\n    Probe { ${fields} }\n  }`);

interface Case {
  code: string;
  src: string;
  severity?: "error" | "warning";
}

/** One minimal source per diagnostic code. `«` marks where the diagnostic must start. */
const CASES: Case[] = [
  // lexer
  { code: "lex/unexpected-char", src: `${H}«@` },
  { code: "lex/unterminated-string", src: `${H}script «"abc` },
  { code: "lex/bad-escape", src: ART('  text t «"a\\qb"') },
  // parser
  { code: "parse/missing-header", src: "«palette p { }" },
  { code: "parse/bad-header", src: "griddle «1.5" },
  { code: "parse/expected-token", src: `${H}palette «{ }` },
  { code: "parse/unexpected-token", src: `${H}«{ }` },
  { code: "parse/unknown-declaration", src: `${H}«wobble x { }` },
  { code: "parse/unknown-node-type", src: ART("  «blob x") },
  { code: "parse/missing-part", src: ART("  rect «r at 0,0 size 1x1") },
  { code: "parse/bad-palette-entry", src: `${H}palette p {\n  a «#12\n}` },
  { code: "parse/bad-template", src: ART('  text t bind «"{1+2}"') },
  { code: "parse/unclosed-block", src: `${PRE}artboard «A 8x8 {\n  group g\n` },
  { code: "parse/artboard-component", src: ART("  «Foo { }") },
  // file level
  { code: "grd/version", src: "griddle «2\n", severity: "error" },
  { code: "grd/duplicate-name", src: `${PRE}palette «p {\n  k #000000\n}` },
  { code: "grd/naming", src: `${PRE}sprite «Bad 1x1 palette=p {\n  k\n}`, severity: "warning" },
  // palettes
  { code: "grd/palette-char-forbidden", src: `${H}palette q {\n  «{ #000000\n}` },
  { code: "grd/palette-char-duplicate", src: `${H}palette q {\n  a #000000\n  «a #ffffff\n}` },
  // sprites
  { code: "grd/sprite-size", src: `${PRE}sprite «z 0x1 palette=p {\n  k\n}` },
  { code: "grd/sprite-no-frames", src: `${PRE}sprite «z 1x1 palette=p {\n}` },
  { code: "grd/row-length", src: `${PRE}sprite z 3x1 palette=p {\n  «kk\n}` },
  { code: "grd/frame-rows", src: `${PRE}sprite z 2x2 palette=p {\n  «kk\n}` },
  { code: "grd/char-not-in-palette", src: `${PRE}sprite z 2x1 palette=p {\n  k«q\n}` },
  { code: "grd/unknown-palette", src: `${PRE}sprite «z 1x1 palette=nope {\n  k\n}` },
  { code: "grd/no-palette", src: `${H}sprite «z 1x1 {\n  k\n}` },
  { code: "grd/sprite-fps", src: `${PRE}sprite «z 1x1 palette=p fps=0 {\n  k\n}` },
  // nine-slice
  { code: "grd/nineslice-unknown-sprite", src: `${PRE}nineslice «nope { top 1 right 1 bottom 1 left 1 }` },
  { code: "grd/nineslice-margins", src: `${PRE}nineslice «s { top 1 right 1 bottom 1 left 1 }` },
  {
    code: "grd/nineslice-duplicate",
    src: `${PRE}nineslice s { top 0 right 0 bottom 0 left 0 }\nnineslice «s { top 0 right 0 bottom 0 left 0 }`,
  },
  { code: "grd/nineslice-missing-rule", src: ART("  nineslice «n: s at 0,0 size 4x4") },
  {
    code: "grd/nineslice-too-small",
    src: `${PRE}sprite big 8x8 palette=p {\n${"  kkkkkkkk\n".repeat(8)}}\nnineslice big { top 2 right 2 bottom 2 left 2 }\nartboard A 8x8 {\n  nineslice «n: big at 0,0 size 2x2\n}`,
    severity: "warning",
  },
  // view models
  { code: "grd/viewmodel-default-type", src: `${H}viewmodel W {\n  «a: number = "x"\n}` },
  { code: "grd/viewmodel-range", src: `${H}viewmodel W {\n  «a: number = 5 range 10..0\n}` },
  { code: "grd/viewmodel-duplicate-prop", src: `${H}viewmodel W {\n  a: number\n  «a: text\n}` },
  { code: "grd/viewmodel-trigger-default", src: `${H}viewmodel W {\n  «t: trigger = 1\n}` },
  // physics settings
  { code: "grd/physics-value", src: `${PRE}artboard A 8x8 {\n  «physics { scale 0 }\n}` },
  { code: "grd/physics-value", src: `${PRE}artboard A 8x8 {\n  «physics { rate 500 }\n}` },
  { code: "grd/layer-duplicate", src: `${PRE}artboard A 8x8 {\n  «physics { layers [a, a] }\n}` },
  {
    code: "grd/layer-count",
    src: `${PRE}artboard A 8x8 {\n  «physics { layers [${Array.from({ length: 16 }, (_, i) => `l${i}`).join(", ")}] }\n}`,
  },
  // scripts and components
  { code: "grd/duplicate-script", src: `${H}script "./a.ts"\nscript «"./a.ts"`, severity: "warning" },
  { code: "grd/unknown-component", src: `${PRE}prefab Q: s {\n  «Nope { }\n}`, severity: "warning" },
  { code: "grd/script-not-imported", src: `${PRE}prefab Q: s {\n  «Pickup { }\n}`, severity: "warning" },
  { code: "grd/unknown-field", src: PROBE_ON("«zzz: 1"), severity: "warning" },
  { code: "grd/duplicate-field", src: PROBE_ON("n: 1  «n: 2") },
  { code: "grd/field-type", src: PROBE_ON('n: «"x"') },
  { code: "grd/field-range", src: PROBE_ON("n: «99") },
  { code: "grd/field-reference", src: PROBE_ON("pf: «Nope") },
  // nodes
  { code: "grd/duplicate-node-id", src: ART("  group «g") },
  { code: "grd/unknown-sprite", src: ART("  sprite «nope at 0,0") },
  { code: "grd/unknown-sprite", src: ART("  sprite «a: nope at 0,0") },
  { code: "grd/unknown-char", src: ART("  rect «r at 0,0 size 1x1 fill=q") },
  { code: "grd/whole-pixels", src: ART("  sprite «s at 0.5,1") },
  { code: "grd/frame-range", src: ART("  sprite «f: s at 0,0 frame=3") },
  { code: "grd/frame-not-allowed", src: ART("  rect «r at 0,0 size 1x1 fill=k frame=1") },
  { code: "grd/clip-not-allowed", src: ART("  sprite «c: s at 0,0 clip") },
  { code: "grd/unknown-artboard", src: `${ART("")}machine M {
  initial a
  state a { goto «Nope }
}
` },
  { code: "grd/opacity-range", src: ART("  rect «r at 0,0 size 1x1 fill=k opacity=2") },
  { code: "grd/unknown-blend", src: ART("  rect «r at 0,0 size 1x1 fill=k blend=overlay") },
  { code: "grd/bad-align", src: ART("  text «t align middle") },
  { code: "grd/unknown-font", src: ART("  text «t font=nope") },
  { code: "grd/text-size", src: ART("  text «t size=9") },
  { code: "grd/text-size", src: ART("  text «t size=0") },
  { code: "grd/font-size", src: `${PRE}font «f 0x7 {\n  --- "A"\n}\n` },
  { code: "grd/font-advance", src: `${PRE}font «f 3x3 advance=0 {\n  --- "A"\n  ...\n  ...\n  ...\n}\n` },
  { code: "grd/font-no-glyphs", src: `${PRE}font «f 3x3 {\n}\n` },
  { code: "grd/font-reserved", src: `${PRE}font «mite 3x1 {\n  --- "A"\n  ...\n}\n` },
  { code: "grd/glyph-char", src: `${PRE}font f 3x1 {\n  --- «"AB"\n  ...\n}\n` },
  { code: "grd/glyph-duplicate", src: `${PRE}font f 3x1 {\n  --- "A"\n  ...\n  --- «"A"\n  ...\n}\n` },
  { code: "grd/row-length", src: `${PRE}font f 3x1 {\n  --- "A"\n  «..\n}\n` },
  { code: "grd/frame-rows", src: `${PRE}font f 3x2 {\n  --- "A"\n  «...\n}\n` },
  { code: "grd/char-not-in-palette", src: `${PRE}font f 3x1 palette=p {\n  --- "A"\n  .«q.\n}\n` },
  { code: "grd/unknown-palette", src: `${PRE}font «f 3x1 palette=nope {\n  --- "A"\n  ...\n}\n` },
  { code: "grd/duplicate-name", src: `${PRE}font f 3x1 {\n  --- "A"\n  ...\n}\nfont «f 3x1 {\n  --- "A"\n  ...\n}\n` },
  { code: "grd/bad-size-value", src: `${PRE}artboard «A 0x8 {\n}` },
  // timelines
  { code: "grd/timeline-length", src: `${ART("")}timeline «t 0f fps=8 {\n}` },
  { code: "grd/timeline-key-range", src: TL("  g.x «9:1") },
  { code: "grd/timeline-key-order", src: TL("  g.x 0:1  «0:2") },
  { code: "grd/timeline-unknown-node", src: TL("  «nope.x 0:1") },
  { code: "grd/timeline-unknown-prop", src: TL("  «g.zzz 0:1") },
  { code: "grd/timeline-value-type", src: TL('  g.x «0:"s"') },
  // machines
  { code: "grd/machine-initial", src: `${PRE}machine «M {\n  state a { }\n}` },
  { code: "grd/machine-unknown-state", src: MACHINE("  state a { }\n  initial «nope") },
  { code: "grd/machine-duplicate-state", src: MACHINE("  initial a\n  state a { }\n  state «a { }") },
  { code: "grd/machine-unknown-timeline", src: MACHINE("  initial a\n  state a { play «nope }") },
  { code: "grd/machine-unknown-trigger", src: MACHINE("  initial a\n  state a { }\n  a -> a on «V.hp") },
  { code: "grd/machine-unreachable", src: MACHINE("  initial a\n  state a { }\n  state «b { }"), severity: "warning" },
  // expressions
  { code: "grd/expr-unknown-path", src: ART("  text t bind «V.nope") },
  { code: "grd/expr-type", src: ART('  text t bind «1 + "a"') },
  { code: "grd/expr-trigger", src: ART("  text t bind «V.t") },
  { code: "grd/bind-type", src: ART("  progress f: s bind «V.name") },
  { code: "grd/expr-unknown-node", src: `${ART("")}machine M {\n  initial a\n  state a { }\n  a -> a when «nope.hovered\n}\n` },
  { code: "grd/expr-input-context", src: ART("  text t bind «g.pressed") },
];

describe("diagnostics: one case per code", () => {
  for (const c of CASES) {
    it(`${c.code}`, () => {
      const { text, line, col } = mark(c.src);
      const found = analyze(text).filter((d) => d.code === c.code);
      expect(found.length, `no ${c.code} in:\n${analyze(text).map(formatDiagnostic).join("\n")}`).toBeGreaterThan(0);
      const at = found.find((d) => d.span.line === line && d.span.col === col);
      expect(at, `${c.code} found at ${found.map((d) => `${d.span.line}:${d.span.col}`).join(", ")}, wanted ${line}:${col}`).toBeDefined();
      expect(at!.span.len).toBeGreaterThan(0);
      expect(at!.message.length).toBeGreaterThan(0);
      if (c.severity !== undefined) expect(at!.severity).toBe(c.severity);
    });
  }

  it("covers every diagnostic code the package declares", () => {
    const covered = new Set(CASES.map((c) => c.code));
    const missing = DIAGNOSTIC_CODES.filter((c) => !covered.has(c));
    expect(missing).toEqual([]);
    const unknown = [...covered].filter((c) => !(DIAGNOSTIC_CODES as readonly string[]).includes(c));
    expect(unknown).toEqual([]);
  });

  it("uses only declared codes", () => {
    for (const c of CASES) {
      const { text } = mark(c.src);
      for (const d of analyze(text)) expect(DIAGNOSTIC_CODES as readonly string[]).toContain(d.code);
    }
  });

  it("suggests fixes for the diagnostics the guidance calls out", () => {
    const { text } = mark(`${PRE}sprite z 12x1 palette=p {\n  «kkkkkkkkkkk\n}`);
    const d = analyze(text).find((x) => x.code === "grd/row-length")!;
    expect(d.message).toBe("row 1 is 11 chars, expected 12");
    expect(d.hint).toContain("add 1 more char");
  });
});

describe("diagnostics: helpers", () => {
  it("formats a diagnostic and detects errors", () => {
    const warn: Diagnostic = { severity: "warning", code: "x/y", message: "careful", span: { line: 2, col: 3, len: 1 } };
    const err: Diagnostic = { severity: "error", code: "x/z", message: "bad", span: { line: 1, col: 1, len: 1 }, hint: "fix it" };
    expect(formatDiagnostic(warn)).toBe("2:3 warning [x/y] careful");
    expect(formatDiagnostic(err)).toBe("1:1 error [x/z] bad (fix it)");
    expect(hasErrors([warn])).toBe(false);
    expect(hasErrors([warn, err])).toBe(true);
  });
});

describe("validator: sprite nodes", () => {
  it("accepts several nodes that share one sprite", () => {
    const d = analyze(ART("  sprite s_a: s at 0,0\n  sprite s_b: s at 4,0\n  sprite s at 0,4"));
    expect(d.map(formatDiagnostic)).toEqual([]);
  });

  it("resolves the explicit sprite, not the id", () => {
    // `s` is a declared sprite, but `other` is not: using it as the reference fails even though the id is fine.
    const d = analyze(ART("  sprite s: other at 0,0")).filter((x) => x.code === "grd/unknown-sprite");
    expect(d).toHaveLength(1);
    expect(d[0]?.message).toContain("`other`");
    // an id that is not a sprite is fine as long as the reference is
    expect(analyze(ART("  sprite not_a_sprite: s at 0,0")).filter((x) => x.code === "grd/unknown-sprite")).toEqual([]);
  });

  it("explains the shorthand when the id is not a sprite", () => {
    const d = analyze(ART("  sprite ghost at 0,0")).find((x) => x.code === "grd/unknown-sprite");
    expect(d?.message).toContain("the id is the sprite name");
    expect(d?.hint).toContain("sprite ghost: <sprite> at X,Y");
  });

  it("accepts timelines on nodes that share a sprite", () => {
    const src = `${ART("  sprite s_a: s at 0,0\n  sprite s_b: s at 4,0")}timeline t 4f fps=8 {\n  s_a.x 0:0\n  s_b.frame 0:1\n}\n`;
    expect(analyze(src).map(formatDiagnostic)).toEqual([]);
  });
});

describe("validator: accepted input", () => {
  it("accepts every field type with a valid value", () => {
    const d = analyze(
      PROBE_ON('n: 5  i: 3  b: true  t: "x"  e: b  c: w  nd: g  pf: P  d: V  as: "./x.png"  v: 1,2  l: [1, 2, 3]'),
    );
    expect(d.map(formatDiagnostic)).toEqual([]);
  });

  it("accepts a digit as a color char when the palette defines it", () => {
    const src = `${H}palette p {\n  5 #000000\n}\nartboard A 8x8 {\n  group h {\n    Probe { c: 5 }\n  }\n}`;
    expect(analyze(src).map(formatDiagnostic)).toEqual([]);
  });

  it("reports field type mismatches for every type", () => {
    const bad = ['n: true', 'i: 1.5', 'b: 1', "t: 5", "e: 7", "e: zzz", "c: 12", "c: ab", "nd: 5", "pf: 5", "d: 5", "as: 5", "v: 1", "l: 5", 'l: ["a"]', "l: [-1]"];
    for (const f of bad) {
      const d = analyze(PROBE_ON(f)).filter((x) => x.severity === "error");
      expect(d.length, f).toBeGreaterThan(0);
    }
  });

  it("checks node references against the enclosing artboard", () => {
    expect(analyze(PROBE_ON("nd: nowhere")).some((d) => d.code === "grd/field-reference")).toBe(true);
    expect(analyze(PROBE_ON("d: Nowhere")).some((d) => d.code === "grd/field-reference")).toBe(true);
  });

  it("reports both min and max violations", () => {
    expect(analyze(PROBE_ON("n: -1")).some((d) => d.code === "grd/field-range")).toBe(true);
    expect(analyze(PROBE_ON("n: 11")).some((d) => d.code === "grd/field-range")).toBe(true);
    expect(analyze(PROBE_ON("n: 10")).filter((d) => d.severity === "error")).toEqual([]);
  });

  it("warns for every component when the registry is empty", () => {
    const d = analyze(PROBE_ON("n: 1"), new Map());
    expect(d.some((x) => x.code === "grd/unknown-component" && x.severity === "warning")).toBe(true);
    expect(hasErrors(d)).toBe(false);
  });

  it("does not mutate the AST", () => {
    const { file } = parse(PROBE_ON("n: 1"));
    const before = JSON.stringify(file);
    validate(file, REG);
    expect(JSON.stringify(file)).toBe(before);
  });

  it("allows a script component when its script is imported (path forms are normalized)", () => {
    const src = `${PRE}script "scripts/Pickup.ts"\nprefab Q: s {\n  Pickup { score: 3 }\n}`;
    expect(analyze(src).map(formatDiagnostic)).toEqual([]);
  });

  it("validates timeline value kinds", () => {
    const ok = TL('  g.x 0:1  2:3\n  g.visible 0:1  1:true\n');
    expect(analyze(ok).map(formatDiagnostic)).toEqual([]);
    const art = `${PRE}artboard A 8x8 {\n  text t\n  sprite s at 0,0\n}\ntimeline tl 4f fps=2 {\n  t.text 0:"a"\n  t.color 0:k\n  t.align 0:left\n  s.sprite 0:s\n  s.frame 0:1\n}\n`;
    expect(analyze(art).map(formatDiagnostic)).toEqual([]);
    const bad = art.replace('t.text 0:"a"', "t.text 0:1").replace("t.align 0:left", "t.align 0:up").replace("s.sprite 0:s", "s.sprite 0:nope").replace("t.color 0:k", "t.color 0:q");
    const codes = analyze(bad).map((d) => d.code);
    expect(codes.filter((c) => c === "grd/timeline-value-type")).toHaveLength(2);
    expect(codes).toContain("grd/unknown-sprite");
    expect(codes).toContain("grd/unknown-char");
  });
});

describe("validator: expressions (R12.3)", () => {
  const bind = (e: string): Diagnostic[] => analyze(ART(`  text t bind ${e}`)).filter((d) => d.code.startsWith("grd/expr") || d.code === "grd/bind-type");

  it("accepts well-typed expressions", () => {
    for (const e of ["V.hp", "V.hp + 1", "V.hp * 2 - 3 / 4 % 5", "-V.hp", "V.name + \"!\"", "V.hp < 3", "V.hp == 5", "V.name != \"a\"", "not (V.hp > 2) or V.hp <= 1 and true", '"HP {V.hp}"', "true", '"plain"']) {
      expect(bind(e).map(formatDiagnostic), e).toEqual([]);
    }
  });

  it("rejects ill-typed expressions", () => {
    for (const e of ["V.hp + V.name", "not V.hp", "-V.name", "V.hp and true", "V.hp == V.name", "V.name < V.name", "V.name * 2", '"x" - 1']) {
      expect(bind(e).some((d) => d.code === "grd/expr-type"), e).toBe(true);
    }
  });

  it("does not cascade after an unknown path", () => {
    expect(bind("Nope.x + 1")).toHaveLength(1);
    expect(bind("V.nope < 1 and true")).toHaveLength(1);
  });

  it("requires Model.prop paths", () => {
    expect(bind("hp").map((d) => d.code)).toEqual(["grd/expr-unknown-path"]);
    expect(bind("V.hp.x").map((d) => d.code)).toEqual(["grd/expr-unknown-path"]);
    expect(bind("Nope.hp").map((d) => d.code)).toEqual(["grd/expr-unknown-path"]);
  });

  it("checks interpolated paths in templates", () => {
    expect(bind('"{V.nope}"').map((d) => d.code)).toEqual(["grd/expr-unknown-path"]);
    expect(bind('"{V.t}"').map((d) => d.code)).toEqual(["grd/expr-trigger"]);
  });

  it("requires number binds on progress and boolean `when` conditions", () => {
    expect(analyze(ART("  progress f: s bind V.hp / 100")).filter((d) => d.severity === "error")).toEqual([]);
    const m = analyze(MACHINE("  initial a\n  state a { }\n  a -> a when V.hp"));
    expect(m.some((d) => d.code === "grd/expr-type")).toBe(true);
  });
});

describe("validator: machines (R11.2)", () => {
  it("treats `*` transitions as making their target reachable", () => {
    const d = analyze(MACHINE("  initial a\n  state a { }\n  state b { }\n  * -> b on V.t"));
    expect(d.filter((x) => x.code === "grd/machine-unreachable")).toEqual([]);
  });

  it("follows transitions for reachability", () => {
    const d = analyze(MACHINE("  initial a\n  state a { }\n  state b { }\n  state c { }\n  a -> b after end\n  b -> c after 100ms"));
    expect(d.filter((x) => x.code === "grd/machine-unreachable")).toEqual([]);
  });

  it("flags more than one initial", () => {
    const d = analyze(MACHINE("  initial a\n  initial b\n  state a { }\n  state b { }"));
    expect(d.filter((x) => x.code === "grd/machine-initial")).toHaveLength(1);
  });

  it("reports transitions between unknown states", () => {
    const d = analyze(MACHINE("  initial a\n  state a { }\n  x -> y after end"));
    expect(d.filter((x) => x.code === "grd/machine-unknown-state")).toHaveLength(2);
  });

  it("checks `on` triggers resolve to trigger properties", () => {
    expect(analyze(MACHINE("  initial a\n  state a { }\n  a -> a on V.t")).filter((d) => d.severity === "error")).toEqual([]);
    expect(analyze(MACHINE("  initial a\n  state a { }\n  a -> a on Nope")).some((d) => d.code === "grd/machine-unknown-trigger")).toBe(true);
  });
});

describe("validator: view models, palettes and nine-slice (R2, R4, R5)", () => {
  it("checks each default against its type", () => {
    const src = `${H}viewmodel W {\n  a: number = 1\n  b: text = "x"\n  c: bool = false\n  d: number = true\n  e: text = 5\n  f: bool = "x"\n}`;
    expect(analyze(src).filter((d) => d.code === "grd/viewmodel-default-type")).toHaveLength(3);
  });

  it("flags a default outside its range and a range on a non-number", () => {
    const d = analyze(`${H}viewmodel W {\n  a: number = 150 range 0..100\n  b: text range 0..1\n}`);
    expect(d.filter((x) => x.code === "grd/viewmodel-range")).toHaveLength(2);
  });

  it("rejects whitespace and the reserved chars as palette chars", () => {
    const d = analyze(`${H}palette q {\n  { #000000\n  " #000000\n  / #000000\n  # #000000\n  \u00a0 #000000\n}`);
    expect(d.filter((x) => x.code === "grd/palette-char-forbidden")).toHaveLength(5);
  });

  it("rejects a non-BMP palette char", () => {
    const d = analyze(`${H}palette q {\n  \u{1F47B} #000000\n}`);
    expect(d.some((x) => x.code === "grd/palette-char-forbidden")).toBe(true);
  });

  it("checks nine-slice margins against the sprite height and negative margins", () => {
    const d = analyze(`${PRE}nineslice s { top 5 right 0 bottom 0 left 0 }`);
    expect(d.filter((x) => x.code === "grd/nineslice-margins")).toHaveLength(1);
  });

  it("accepts margins that leave a center", () => {
    const src = `${PRE}sprite big 8x8 palette=p {\n${"  kkkkkkkk\n".repeat(8)}}\nnineslice big { top 2 right 2 bottom 2 left 2 fill stretch }`;
    expect(analyze(src).map(formatDiagnostic)).toEqual([]);
  });

  it("uses the first declared palette when a sprite names none", () => {
    expect(analyze(`${PRE}sprite z 2x1 {\n  kw\n}`).map(formatDiagnostic)).toEqual([]);
    expect(analyze(`${PRE}sprite z 2x1 {\n  kq\n}`).some((d) => d.code === "grd/char-not-in-palette")).toBe(true);
  });

  it("reports each unknown grid char once per sprite", () => {
    const d = analyze(`${PRE}sprite z 4x2 palette=p {\n  qqqq\n  qqqq\n}`);
    expect(d.filter((x) => x.code === "grd/char-not-in-palette")).toHaveLength(1);
  });

  it("does not check grids of `from` sprites", () => {
    expect(analyze(`${PRE}sprite z 8x8 from "./z.png"`).map(formatDiagnostic)).toEqual([]);
  });

  it("flags duplicate artboards, machines, prefabs and timelines", () => {
    const src = `${ART("")}artboard A 8x8 {\n}\nprefab P: s {\n}\ntimeline t 1f fps=1 {\n}\ntimeline t 1f fps=1 {\n}\nmachine M {\n  initial a\n  state a { }\n}\nmachine M {\n  initial a\n  state a { }\n}`;
    expect(analyze(src).filter((d) => d.code === "grd/duplicate-name")).toHaveLength(4);
  });
});
