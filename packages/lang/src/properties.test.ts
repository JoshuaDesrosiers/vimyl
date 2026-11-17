import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_SCHEMAS,
  ZERO_SPAN,
  applyDefaults,
  createRegistry,
  lex,
  parse,
  print,
  stripSpans,
  validate,
  valuesEqual,
  type ComponentNode,
  type ComponentSchema,
  type FieldSchema,
  type FileNode,
  type PrefabNode,
  type Value,
} from "./index";
import * as arb from "./test-arbitraries";
import { EXAMPLE_SCRIPT_SCHEMAS } from "./test-script-schemas";

const hud = readFileSync(new URL("../../../examples/hud.grd", import.meta.url), "utf8");
const REG = createRegistry(BUILTIN_SCHEMAS, EXAMPLE_SCRIPT_SCHEMAS);

describe("property: print/parse round trip (R13.3)", () => {
  it("parse(print(ast)) equals ast, ignoring spans, with no diagnostics", () => {
    fc.assert(
      fc.property(arb.fileNode, (ast) => {
        const source = print(ast);
        const { file, diagnostics } = parse(source);
        expect(diagnostics.map((d) => `${d.span.line}:${d.span.col} ${d.message}`)).toEqual([]);
        expect(stripSpans(file)).toEqual(stripSpans(ast));
      }),
      { numRuns: 400 },
    );
  });

  it("print is idempotent: print(parse(print(ast))) === print(ast)", () => {
    fc.assert(
      fc.property(arb.fileNode, (ast) => {
        const once = print(ast);
        expect(print(parse(once).file)).toBe(once);
      }),
      { numRuns: 400 },
    );
  });

  it("round-trips every expression through print and parse", () => {
    fc.assert(
      fc.property(arb.expr(4), (e) => {
        const ast: FileNode = {
          kind: "file",
          version: 1,
          versionSpan: ZERO_SPAN,
          headerComments: [],
          trailingComments: [],
          decls: [
            {
              kind: "artboard",
              name: "A",
              width: 1,
              height: 1,
              bg: null,
              label: null,
              physics: null,
              span: ZERO_SPAN,
              comments: [],
              trailingComments: [],
              nodes: [
                { kind: "node", nodeType: "text", id: "t", props: {}, bind: e, children: [], components: [], span: ZERO_SPAN, comments: [], trailingComments: [] },
              ],
            },
          ],
        };
        const { file, diagnostics } = parse(print(ast));
        expect(diagnostics).toEqual([]);
        expect(stripSpans(file)).toEqual(stripSpans(ast));
      }),
      { numRuns: 500 },
    );
  });

  it("round-trips every value form through a component block", () => {
    fc.assert(
      fc.property(arb.value, (v) => {
        const comp: ComponentNode = {
          kind: "component",
          type: "Foo",
          disabled: false,
          fields: [{ kind: "field", key: "a", value: v, span: ZERO_SPAN, valueSpan: ZERO_SPAN, comments: [] }],
          span: ZERO_SPAN,
          comments: [],
          trailingComments: [],
        };
        const prefab: PrefabNode = { kind: "prefab", name: "P", sprite: "s", components: [comp], children: [], span: ZERO_SPAN, comments: [], trailingComments: [] };
        const ast: FileNode = { kind: "file", version: 1, versionSpan: ZERO_SPAN, headerComments: [], trailingComments: [], decls: [prefab] };
        const { file, diagnostics } = parse(print(ast));
        expect(diagnostics).toEqual([]);
        expect(stripSpans(file)).toEqual(stripSpans(ast));
      }),
      { numRuns: 500 },
    );
  });

  it("keeps leading comments on every declaration, node and component", () => {
    fc.assert(
      fc.property(arb.fileNode, (ast) => {
        const { file } = parse(print(ast));
        expect(file.headerComments).toEqual(ast.headerComments);
        expect(file.trailingComments).toEqual(ast.trailingComments);
        expect(file.decls.map((d) => d.comments)).toEqual(ast.decls.map((d) => d.comments));
      }),
      { numRuns: 200 },
    );
  });

  it("round-trips the reference file with and without a registry", () => {
    for (const reg of [undefined, REG]) {
      const first = parse(hud).file;
      const printed = print(first, reg);
      expect(stripSpans(parse(printed).file)).toEqual(stripSpans(first));
      expect(print(parse(printed).file, reg)).toBe(printed);
    }
  });
});

// ---------------------------------------------------------------- default elision (R8.3)

const FIELD_TYPES = ["number", "int", "bool", "text", "enum", "color", "node", "prefab", "data", "asset", "vec2", "list"] as const;

const schemaArb: fc.Arbitrary<ComponentSchema> = fc
  .record({
    type: arb.typeName,
    fields: fc.uniqueArray(
      fc.record({
        key: arb.name,
        type: fc.constantFrom(...FIELD_TYPES),
        default: arb.value,
      }),
      { selector: (f) => f.key, maxLength: 6 },
    ),
  })
  .map(({ type, fields }) => ({
    type,
    category: "Test",
    source: "builtin" as const,
    fields: fields.map((f): FieldSchema => ({ key: f.key, type: f.type, default: f.default })),
  }));

interface ElisionCase {
  schema: ComponentSchema;
  /** For each schema field: whether it is written, and whether it equals the default. */
  plan: { present: boolean; useDefault: boolean; value: Value }[];
  extras: { key: string; value: Value }[];
  order: number[];
  disabled: boolean;
}

const elisionCase: fc.Arbitrary<ElisionCase> = schemaArb.chain((schema) =>
  fc.record({
    schema: fc.constant(schema),
    plan: fc.tuple(...schema.fields.map(() => fc.record({ present: fc.boolean(), useDefault: fc.boolean(), value: arb.value }))).map((p) => p as ElisionCase["plan"]),
    extras: fc.uniqueArray(fc.record({ key: arb.name.map((n) => `x_${n}`), value: arb.value }), { selector: (e) => e.key, maxLength: 2 }),
    order: fc.shuffledSubarray([...schema.fields.keys()], { minLength: schema.fields.length, maxLength: schema.fields.length }),
    disabled: fc.boolean(),
  }),
);

describe("property: default elision (R8.3)", () => {
  it("print(registry) -> parse -> applyDefaults gives back the original values", () => {
    fc.assert(
      fc.property(elisionCase, (c) => {
        const { schema } = c;
        // Written fields appear in a shuffled order, followed by unknown fields.
        const written: { key: string; value: Value }[] = [];
        const expected: Record<string, Value> = Object.create(null) as Record<string, Value>;
        for (const f of schema.fields) expected[f.key] = f.default;
        for (const idx of c.order) {
          const f = schema.fields[idx]!;
          const p = c.plan[idx]!;
          if (!p.present) continue;
          const value = p.useDefault ? f.default : p.value;
          written.push({ key: f.key, value });
          expected[f.key] = value;
        }
        for (const e of c.extras) written.push(e);

        const comp: ComponentNode = {
          kind: "component",
          type: schema.type,
          disabled: c.disabled,
          fields: written.map((w) => ({ kind: "field", key: w.key, value: w.value, span: ZERO_SPAN, valueSpan: ZERO_SPAN, comments: [] })),
          span: ZERO_SPAN,
          comments: [],
          trailingComments: [],
        };
        const prefab: PrefabNode = { kind: "prefab", name: "P", sprite: "s", components: [comp], children: [], span: ZERO_SPAN, comments: [], trailingComments: [] };
        const ast: FileNode = { kind: "file", version: 1, versionSpan: ZERO_SPAN, headerComments: [], trailingComments: [], decls: [prefab] };
        const registry = createRegistry([schema]);

        const source = print(ast, registry);
        const parsed = parse(source);
        expect(parsed.diagnostics).toEqual([]);
        const back = (parsed.file.decls[0] as PrefabNode).components[0]!;
        expect(back.disabled).toBe(c.disabled);

        // 1. Filling defaults restores every value.
        const filled = applyDefaults(schema, back.fields);
        for (const f of schema.fields) expect(valuesEqual(filled[f.key]!, expected[f.key]!), f.key).toBe(true);

        // 2. Nothing equal to its default was written, and the rest follows schema order.
        const wantKeys = schema.fields.filter((f) => written.some((w) => w.key === f.key) && !valuesEqual(expected[f.key]!, f.default)).map((f) => f.key);
        const gotKnown = back.fields.map((f) => f.key).filter((k) => schema.fields.some((f) => f.key === k));
        expect(gotKnown).toEqual(wantKeys);

        // 3. Unknown fields are kept, in their original order, after the known ones.
        expect(back.fields.slice(back.fields.length - c.extras.length).map((f) => f.key)).toEqual(c.extras.map((e) => e.key));
        for (const e of c.extras) expect(valuesEqual(back.fields.find((f) => f.key === e.key)!.value, e.value)).toBe(true);

        // 4. Printing again is stable.
        expect(print(parsed.file, registry)).toBe(source);
      }),
      { numRuns: 300 },
    );
  });

  it("writes `{ }` when every field equals its default", () => {
    const schema: ComponentSchema = {
      type: "Foo",
      category: "Test",
      source: "builtin",
      fields: [{ key: "a", type: "number", default: { t: "num", v: 1 } }],
    };
    const comp: ComponentNode = {
      kind: "component",
      type: "Foo",
      disabled: false,
      fields: [{ kind: "field", key: "a", value: { t: "num", v: 1 }, span: ZERO_SPAN, valueSpan: ZERO_SPAN, comments: [] }],
      span: ZERO_SPAN,
      comments: [],
      trailingComments: [],
    };
    const ast: FileNode = {
      kind: "file",
      version: 1,
      versionSpan: ZERO_SPAN,
      headerComments: [],
      trailingComments: [],
      decls: [{ kind: "prefab", name: "P", sprite: "s", components: [comp], children: [], span: ZERO_SPAN, comments: [], trailingComments: [] }],
    };
    expect(print(ast, createRegistry([schema]))).toContain("  Foo { }\n");
    expect(print(ast)).toContain("  Foo { a: 1 }\n");
  });

  it("keeps blocks of unknown component types exactly as written", () => {
    const src = "griddle 1\n\nprefab P: s {\n  Mystery { z: 1  a: \"x\" }\n}\n";
    const { file } = parse(src);
    expect(print(file, REG)).toBe(src);
  });

  it("keeps `-0` distinct from a default of `0`", () => {
    const schema: ComponentSchema = {
      type: "Foo",
      category: "Test",
      source: "builtin",
      fields: [{ key: "a", type: "number", default: { t: "num", v: 0 } }],
    };
    const { file } = parse("griddle 1\n\nprefab P: s {\n  Foo { a: -0 }\n}\n");
    const printed = print(file, createRegistry([schema]));
    expect(printed).toContain("Foo { a: -0 }");
  });
});

// ---------------------------------------------------------------- never throws (R13.2)

const NASTY = ["{", "}", "[", "]", '"', "\\", "//", "---", "->", "*", "#", "=", ".", "..", ":", ",", "\n", "\t", "\u0000", "\uD800", "\u{1F47B}", "bind ", "state ", "palette x {", "sprite z 2x2 {", "0:", "1e999", "-"];

const mutation = fc.record({
  kind: fc.constantFrom("delete", "insert", "duplicate", "swap-lines", "truncate", "replace"),
  a: fc.nat(),
  b: fc.nat(),
  s: fc.constantFrom(...NASTY),
});

function mutate(source: string, ms: readonly { kind: string; a: number; b: number; s: string }[]): string {
  let out = source;
  for (const m of ms) {
    if (out.length === 0) out = "x";
    const i = m.a % (out.length + 1);
    const j = Math.min(out.length, i + (m.b % 40));
    switch (m.kind) {
      case "delete":
        out = out.slice(0, i) + out.slice(j);
        break;
      case "insert":
        out = out.slice(0, i) + m.s + out.slice(i);
        break;
      case "duplicate":
        out = out.slice(0, j) + out.slice(i, j) + out.slice(j);
        break;
      case "swap-lines": {
        const lines = out.split("\n");
        const x = m.a % lines.length;
        const y = m.b % lines.length;
        const t = lines[x]!;
        lines[x] = lines[y]!;
        lines[y] = t;
        out = lines.join("\n");
        break;
      }
      case "truncate":
        out = out.slice(0, i);
        break;
      default:
        out = out.slice(0, i) + m.s + out.slice(j);
    }
  }
  return out;
}

/** Everything a consumer relies on, checked for any input. */
function checkWellFormed(source: string): void {
  const { file, diagnostics } = parse(source);
  expect(file.kind).toBe("file");
  let prevLine = 0;
  let prevCol = 0;
  for (const d of diagnostics) {
    expect(Number.isInteger(d.span.line) && d.span.line >= 1).toBe(true);
    expect(Number.isInteger(d.span.col) && d.span.col >= 1).toBe(true);
    expect(Number.isInteger(d.span.len) && d.span.len >= 0).toBe(true);
    expect(d.message.length).toBeGreaterThan(0);
    expect(d.span.line > prevLine || (d.span.line === prevLine && d.span.col >= prevCol)).toBe(true);
    prevLine = d.span.line;
    prevCol = d.span.col;
  }
  // The rest of the pipeline must also cope with whatever the parser produced.
  validate(file, REG);
  print(file, REG);
  print(file);
}

const SEEDS: string[] = [
  hud,
  "griddle 1\npalette p {\n  . transparent\n  k #000000\n}\nsprite s 2x2 palette=p {\n  kk\n  kk\n  ---\n  ..\n  ..\n}\n",
  'griddle 1\nviewmodel V {\n  a: number = 1 range 0..2\n  t: trigger\n}\nmachine M {\n  initial a\n  state a { play t }\n  * -> a on V.t\n  a -> a when V.a < 2 and not true\n}\ntimeline t 4f fps=2 loop {\n  g.x 0:1  2:3\n}\n',
  'griddle 1\nartboard A 8x8 bg=k {\n  text t at 1,2 "x" align left color=y bind "S {V.a}" {\n    Foo { a: [1,2, 3]  b: "q\\n" }\n  }\n}\n',
];

describe("property: mutated sources never throw (R13.2)", () => {
  it("survives random edits of valid and example sources", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SEEDS), fc.array(mutation, { minLength: 1, maxLength: 8 }), (seed, ms) => {
        checkWellFormed(mutate(seed, ms));
      }),
      { numRuns: 1500 },
    );
  });

  it("survives random edits of printed random ASTs", () => {
    fc.assert(
      fc.property(arb.fileNode, fc.array(mutation, { minLength: 1, maxLength: 6 }), (ast, ms) => {
        checkWellFormed(mutate(print(ast), ms));
      }),
      { numRuns: 400 },
    );
  });

  it("survives arbitrary strings, including lone surrogates and control chars", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: "binary", maxLength: 200 }), fc.string({ maxLength: 200 }), arb.text), (s) => {
        checkWellFormed(s);
      }),
      { numRuns: 1000 },
    );
  });

  it("survives every prefix of the reference file", () => {
    for (let n = 0; n <= hud.length; n++) checkWellFormed(hud.slice(0, n));
  });

  it("survives every prefix of printed random ASTs (declarations cut off anywhere)", () => {
    fc.assert(
      fc.property(arb.fileNode, (ast) => {
        const source = print(ast);
        for (let n = 0; n <= Math.min(source.length, 500); n++) checkWellFormed(source.slice(0, n));
      }),
      { numRuns: 60 },
    );
  });

  it("survives every line deleted from the reference file", () => {
    const lines = hud.split("\n");
    for (let i = 0; i < lines.length; i++) checkWellFormed(lines.filter((_, k) => k !== i).join("\n"));
  });

  it("keeps lexer token arrays consistent", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 300 }), (s) => {
        const ts = lex(s);
        expect(ts.count).toBeGreaterThanOrEqual(1);
        let prevEnd = 0;
        for (let i = 0; i < ts.count; i++) {
          expect(ts.starts[i]!).toBeGreaterThanOrEqual(prevEnd);
          expect(ts.ends[i]!).toBeGreaterThanOrEqual(ts.starts[i]!);
          expect(ts.ends[i]!).toBeLessThanOrEqual(s.length);
          prevEnd = ts.ends[i]!;
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe("property: diagnostics point at real source positions", () => {
  it("every span lies inside the source", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SEEDS), fc.array(mutation, { minLength: 1, maxLength: 6 }), (seed, ms) => {
        const source = mutate(seed, ms);
        const lines = source.split("\n");
        const { file, diagnostics } = parse(source);
        for (const d of [...diagnostics, ...validate(file, REG)]) {
          expect(d.span.line).toBeLessThanOrEqual(lines.length);
          const line = lines[d.span.line - 1]!;
          expect(d.span.col - 1).toBeLessThanOrEqual(line.length);
        }
      }),
      { numRuns: 500 },
    );
  });
});

// ---------------------------------------------------------------- comments are never lost (R13.5)

/** Text of every `//` comment line in canonical output, trimmed. */
function commentLines(source: string): string[] {
  return source
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("//"));
}

describe("property: no comment is ever dropped (R13.5)", () => {
  it("keeps every comment injected at any line boundary of a printed AST", () => {
    fc.assert(
      fc.property(arb.fileNode, fc.array(fc.nat(), { minLength: 1, maxLength: 6 }), (ast, positions) => {
        const lines = print(ast).split("\n");
        const markers: string[] = [];
        positions.forEach((p, n) => {
          const marker = `// injected-${n}`;
          markers.push(marker);
          lines.splice(p % (lines.length + 1), 0, marker);
        });
        const source = lines.join("\n");
        const { file, diagnostics } = parse(source);
        // Comments never change the syntax, so a valid file stays valid.
        expect(diagnostics.map((d) => `${d.span.line}:${d.span.col} ${d.message}`)).toEqual([]);
        const printed = print(file);
        const found = commentLines(printed);
        for (const m of markers) expect(found.filter((l) => l === m), m).toHaveLength(1);
        // The second pass is stable: comments settle in their slots and stay there.
        const again = print(parse(printed).file);
        expect(again).toBe(printed);
        expect(stripSpans(parse(printed).file)).toEqual(stripSpans(file));
      }),
      { numRuns: 500 },
    );
  });

  it("keeps every comment of the reference file when comments are injected before each closing brace", () => {
    const lines = hud.split("\n");
    const out: string[] = [];
    let n = 0;
    for (const line of lines) {
      if (line.trimStart().startsWith("}")) out.push(`${line.slice(0, line.length - line.trimStart().length)}  // before-close-${n++}`);
      out.push(line);
    }
    expect(n).toBeGreaterThan(20);
    const { file, diagnostics } = parse(out.join("\n"));
    expect(diagnostics).toEqual([]);
    const printed = print(file, REG);
    for (let i = 0; i < n; i++) expect(printed).toContain(`// before-close-${i}`);
    expect(print(parse(printed).file, REG)).toBe(printed);
  });

  it("round-trips trailing and list-item comments through print and parse for every block kind", () => {
    fc.assert(
      fc.property(arb.fileNode, (ast) => {
        const { file } = parse(print(ast));
        expect(stripSpans(file)).toEqual(stripSpans(ast));
        // every generated comment is still somewhere in the output
        const want = commentLines(print(ast)).sort();
        const got = commentLines(print(file)).sort();
        expect(got).toEqual(want);
      }),
      { numRuns: 300 },
    );
  });

  it("keeps comments when an erroneous file is repaired by the parser", () => {
    const src = 'griddle 1\n\nartboard A 8x8 {\n  // keep one\n  rect r at 1,1\n  // keep two\n}\n// keep three\n';
    const { file } = parse(src);
    const printed = print(file);
    for (const c of ["// keep one", "// keep two", "// keep three"]) expect(printed).toContain(c);
  });
});