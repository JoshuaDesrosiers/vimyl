import { describe, expect, it } from "vitest";
import type { ArtboardNode, ComponentNode, Expr, MachineNode, PaletteNode, PrefabNode, SceneNode, SpriteNode, Value } from "./ast";
import { stripSpans } from "./ast";
import { parse } from "./parser";
import { printExpr } from "./printer";

const H = "griddle 1\n";

function ok(src: string) {
  const r = parse(src);
  expect(r.diagnostics.map((d) => `${d.span.line}:${d.span.col} ${d.code} ${d.message}`)).toEqual([]);
  return r.file;
}

function artboard(body: string): ArtboardNode {
  const f = ok(`${H}artboard A 96x64 bg=k {\n${body}\n}`);
  return f.decls[0] as ArtboardNode;
}

function node(src: string): SceneNode {
  return artboard(src).nodes[0]!;
}

function component(src: string): ComponentNode {
  return node(`group g {\n${src}\n}`).components[0]!;
}

/** Parses `bind <expr>` through a text node. */
function expr(src: string): Expr {
  const n = node(`text t bind ${src}`);
  return n.bind!;
}

describe("parser: header (R1)", () => {
  it("records the version", () => {
    expect(ok("griddle 1").version).toBe(1);
    expect(ok("griddle 7").version).toBe(7);
  });

  it("reports a missing header at 1:1 and keeps parsing", () => {
    const r = parse("palette p { k #000000 }");
    expect(r.diagnostics[0]).toMatchObject({ code: "parse/missing-header", span: { line: 1, col: 1 } });
    expect(r.file.version).toBeNull();
    expect(r.file.decls).toHaveLength(1);
  });

  it("reports a missing header in an empty file", () => {
    expect(parse("").diagnostics[0]?.code).toBe("parse/missing-header");
  });

  it("rejects a fractional version", () => {
    const r = parse("griddle 1.5");
    expect(r.diagnostics[0]?.code).toBe("parse/bad-header");
  });

  it("rejects a header without a version", () => {
    expect(parse("griddle\npalette p { }").diagnostics[0]?.code).toBe("parse/expected-token");
  });
});

describe("parser: palette (R2)", () => {
  it("parses entries, lowercases colors and accepts symbol chars", () => {
    const p = ok(`${H}palette sweetie {\n  . transparent\n  k #1A1C2C\n  - #ff000080\n}`).decls[0] as PaletteNode;
    expect(p.entries.map((e) => [e.char, e.color])).toEqual([
      [".", "transparent"],
      ["k", "#1a1c2c"],
      ["-", "#ff000080"],
    ]);
  });

  it("reports bad colors and missing colors", () => {
    const r = parse(`${H}palette p {\n  a #12\n  b\n  c #000000\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/bad-palette-entry", "parse/bad-palette-entry"]);
    expect((r.file.decls[0] as PaletteNode).entries.map((e) => e.char)).toEqual(["c"]);
  });

  it("keeps forbidden chars for the validator", () => {
    const p = ok(`${H}palette p {\n  { #000000\n}`).decls[0] as PaletteNode;
    expect(p.entries[0]?.char).toBe("{");
  });
});

describe("parser: sprites (R3)", () => {
  it("parses frames separated by ---", () => {
    const s = ok(`${H}sprite bat 3x2 palette=p fps=6 {\n  abc\n  def\n  ---\n  ghi\n  jkl\n}`).decls[0] as SpriteNode;
    expect(s).toMatchObject({ name: "bat", width: 3, height: 2, palette: "p", fps: 6, from: null });
    expect(s.frames.map((f) => f.rows)).toEqual([
      ["abc", "def"],
      ["ghi", "jkl"],
    ]);
    expect(s.frames[0]?.rowSpans[1]).toEqual({ line: 4, col: 3, len: 3 });
  });

  it("parses `from` sprites", () => {
    const s = ok(`${H}sprite hero 16x16 fps=2 from "./art/hero.png"`).decls[0] as SpriteNode;
    expect(s.from).toBe("./art/hero.png");
    expect(s.frames).toEqual([]);
    expect(s.fps).toBe(2);
  });

  it("keeps an empty trailing frame after a trailing ---", () => {
    const s = ok(`${H}sprite a 1x1 {\n  k\n  ---\n}`).decls[0] as SpriteNode;
    expect(s.frames.map((f) => f.rows.length)).toEqual([1, 0]);
  });

  it("requires a size and a body", () => {
    expect(parse(`${H}sprite a {\n k\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
    expect(parse(`${H}sprite a 1x1\npalette p { }`).diagnostics[0]?.code).toBe("parse/expected-token");
  });
});

describe("parser: nineslice, viewmodel and script (R4, R5, R6)", () => {
  it("parses a nineslice rule with margins in any order", () => {
    const f = ok(`${H}nineslice panel { left 1 top 2 right 3 bottom 4 fill tile }`);
    expect(stripSpans(f.decls[0])).toMatchObject({ kind: "nineslice", sprite: "panel", top: 2, right: 3, bottom: 4, left: 1, fill: "tile" });
  });

  it("leaves fill null when omitted", () => {
    const f = ok(`${H}nineslice panel { top 1 right 1 bottom 1 left 1 }`);
    expect(f.decls[0]).toMatchObject({ fill: null });
  });

  it("reports missing margins and unknown options", () => {
    const r = parse(`${H}nineslice panel { top 1 wobble 2 }`);
    const codes = r.diagnostics.map((d) => d.code);
    expect(codes).toContain("parse/unexpected-token");
    expect(codes.filter((c) => c === "parse/missing-part")).toHaveLength(3);
  });

  it("parses view model props with defaults and ranges", () => {
    const f = ok(
      `${H}viewmodel Player {\n  name: text = "BOO!"\n  hp: number = 72 range 0..100\n  neg: number = -5 range -10..10\n  alive: bool = true\n  isHurt: trigger\n}`,
    );
    const vm = f.decls[0];
    expect(vm?.kind === "viewmodel" && vm.props.map((p) => [p.name, p.type, p.default, p.range])).toEqual([
      ["name", "text", { t: "str", v: "BOO!" }, null],
      ["hp", "number", { t: "num", v: 72 }, { min: 0, max: 100 }],
      ["neg", "number", { t: "num", v: -5 }, { min: -10, max: 10 }],
      ["alive", "bool", { t: "bool", v: true }, null],
      ["isHurt", "trigger", null, null],
    ]);
  });

  it("rejects unknown view model types", () => {
    const r = parse(`${H}viewmodel P {\n  a: float\n  b: number\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/expected-token"]);
    expect(r.file.decls[0]?.kind === "viewmodel" && r.file.decls[0].props.map((p) => p.name)).toEqual(["b"]);
  });

  it("parses script imports", () => {
    const f = ok(`${H}script "./scripts/A.ts"\nscript "./scripts/B.ts"`);
    expect(f.decls.map((d) => d.kind === "script" && d.path)).toEqual(["./scripts/A.ts", "./scripts/B.ts"]);
  });

  it("requires a quoted path", () => {
    expect(parse(`${H}script A.ts`).diagnostics[0]?.code).toBe("parse/expected-token");
  });
});

describe("parser: artboards and node forms (R7)", () => {
  it("parses the artboard head", () => {
    const a = ok(`${H}artboard Hud 96x64 bg=k {\n}`).decls[0] as ArtboardNode;
    expect(a).toMatchObject({ name: "Hud", width: 96, height: 64, bg: "k", nodes: [] });
    expect((ok(`${H}artboard Hud 8x8 {\n}`).decls[0] as ArtboardNode).bg).toBeNull();
  });

  it("parses symbol bg chars", () => {
    expect((ok(`${H}artboard Hud 8x8 bg=. {\n}`).decls[0] as ArtboardNode).bg).toBe(".");
  });

  it("parses camera and group", () => {
    expect(node("camera main")).toMatchObject({ nodeType: "camera", id: "main", props: {} });
    expect(node("group entities")).toMatchObject({ nodeType: "group", id: "entities" });
  });

  it("parses rect", () => {
    expect(stripSpans(node("rect floor at 0,54 size 96x10 fill=s")).props).toEqual({
      at: { t: "vec", x: 0, y: 54 },
      size: { t: "vec", x: 96, y: 10 },
      fill: { t: "ident", v: "s" },
    });
  });

  it("parses sprite with negative positions", () => {
    expect(node("sprite ghost at -3,-4").props.at).toEqual({ t: "vec", x: -3, y: -4 });
  });

  it("resolves the sprite of a shorthand sprite node to its id", () => {
    expect(stripSpans(node("sprite ghost at 1,2")).props).toEqual({
      sprite: { t: "ident", v: "ghost" },
      at: { t: "vec", x: 1, y: 2 },
    });
  });

  it("parses `sprite id: name at X,Y` so nodes can share a sprite", () => {
    const a = artboard("  sprite ghost_a: ghost at 10,42\n  sprite ghost_b: ghost at 40,42\n  sprite ghost at 70,42");
    expect(a.nodes.map((n) => [n.id, n.props.sprite])).toEqual([
      ["ghost_a", { t: "ident", v: "ghost" }],
      ["ghost_b", { t: "ident", v: "ghost" }],
      ["ghost", { t: "ident", v: "ghost" }],
    ]);
  });

  it("parses a sprite node with a body and an explicit sprite", () => {
    const n = node("sprite a: ghost at 1,2 {\n  Foo { }\n}");
    expect(n.props.sprite).toEqual({ t: "ident", v: "ghost" });
    expect(n.components).toHaveLength(1);
  });

  it("reports a missing sprite name after the colon", () => {
    const r = parse(`${H}artboard A 8x8 {\n  sprite a: 5 at 1,2\n}`);
    expect(r.diagnostics.map((d) => d.code)).toContain("parse/expected-token");
  });

  it("parses nineslice", () => {
    expect(stripSpans(node("nineslice hp_bar: bar at 38,32 size 52x6")).props).toEqual({
      sprite: { t: "ident", v: "bar" },
      at: { t: "vec", x: 38, y: 32 },
      size: { t: "vec", x: 52, y: 6 },
    });
  });

  it("parses every text option", () => {
    const n = node('text t at 28,33 "HP" color=y align center bind Player.name');
    expect(stripSpans(n.props)).toEqual({
      at: { t: "vec", x: 28, y: 33 },
      text: { t: "str", v: "HP" },
      color: { t: "ident", v: "y" },
      align: { t: "ident", v: "center" },
    });
    expect(printExpr(n.bind!)).toBe("Player.name");
  });

  it("parses a bare text node", () => {
    const n = node("text t");
    expect(n.props).toEqual({});
    expect(n.bind).toBeNull();
  });

  it("parses progress with a bind expression", () => {
    const n = node("progress hp_fill: fill bind Player.hp / 100");
    expect(n.props.sprite).toEqual({ t: "ident", v: "fill" });
    expect(printExpr(n.bind!)).toBe("Player.hp / 100");
  });

  it("parses nested bodies with components and children", () => {
    const n = node("nineslice d: panel at 1,2 size 3x4 {\n  Foo { a: 1 }\n  text m\n}");
    expect(n.components.map((c) => c.type)).toEqual(["Foo"]);
    expect(n.children.map((c) => c.id)).toEqual(["m"]);
  });

  it("reports missing node parts", () => {
    const r = parse(`${H}artboard A 8x8 {\n  rect floor at 0,0\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/missing-part", "parse/missing-part"]);
  });

  it("reports unknown node types and recovers at the next node", () => {
    const r = parse(`${H}artboard A 8x8 {\n  blob x at 1,1 {\n    Foo { }\n  }\n  group g\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/unknown-node-type"]);
    expect((r.file.decls[0] as ArtboardNode).nodes.map((n) => n.id)).toEqual(["g"]);
  });

  it("rejects components directly on an artboard but keeps the nodes", () => {
    const r = parse(`${H}artboard A 8x8 {\n  Foo { }\n  group g\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/artboard-component"]);
    expect((r.file.decls[0] as ArtboardNode).nodes).toHaveLength(1);
  });
});

describe("parser: components (R8, R9)", () => {
  it("parses every value form", () => {
    const c = component(
      `Foo disabled { n: 1.5  neg: -2  b: true  off: false  id: dynamic  s: "hi \\"there\\"\\n"  v: 4,-8  l: [1, 2, 3]  e: [ ]  nested: [[1, 2], [3]] }`,
    );
    expect(c.disabled).toBe(true);
    const by = Object.fromEntries(c.fields.map((f) => [f.key, f.value]));
    expect(by).toEqual({
      n: { t: "num", v: 1.5 },
      neg: { t: "num", v: -2 },
      b: { t: "bool", v: true },
      off: { t: "bool", v: false },
      id: { t: "ident", v: "dynamic" },
      s: { t: "str", v: 'hi "there"\n' },
      v: { t: "vec", x: 4, y: -8 },
      l: { t: "list", items: [1, 2, 3].map((v) => ({ t: "num", v })) },
      e: { t: "list", items: [] },
      nested: {
        t: "list",
        items: [
          { t: "list", items: [{ t: "num", v: 1 }, { t: "num", v: 2 }] },
          { t: "list", items: [{ t: "num", v: 3 }] },
        ],
      },
    });
  });

  it("distinguishes list separators from vectors by whitespace", () => {
    const v = (src: string): Value => component(`Foo { a: ${src} }`).fields[0]!.value;
    expect(v("[1, 2]")).toEqual({ t: "list", items: [{ t: "num", v: 1 }, { t: "num", v: 2 }] });
    expect(v("[1,2]")).toEqual({ t: "list", items: [{ t: "vec", x: 1, y: 2 }] });
    expect(v("[1,2, 3]")).toEqual({ t: "list", items: [{ t: "vec", x: 1, y: 2 }, { t: "num", v: 3 }] });
    expect(v("[1 ,2]")).toEqual({ t: "list", items: [{ t: "num", v: 1 }, { t: "num", v: 2 }] });
  });

  it("allows fields on separate lines and keeps their order", () => {
    const c = component("Foo {\n  b: 1\n  a: 2\n}");
    expect(c.fields.map((f) => f.key)).toEqual(["b", "a"]);
  });

  it("parses empty blocks and the disabled flag", () => {
    expect(component("Camera { }")).toMatchObject({ type: "Camera", disabled: false, fields: [] });
    expect(component("Outline disabled { }")).toMatchObject({ disabled: true });
  });

  it("records spans of keys and values", () => {
    const f = component("Foo { speed: 12 }").fields[0]!;
    expect(f.span).toMatchObject({ col: 7, len: 5 });
    expect(f.valueSpan).toMatchObject({ col: 14, len: 2 });
  });

  it("parses prefabs with components and child nodes", () => {
    const f = ok(`${H}prefab Gem: gem {\n  RigidBody { }\n  Pickup { score: 5 }\n  group inner\n}`);
    const p = f.decls[0] as PrefabNode;
    expect(p).toMatchObject({ name: "Gem", sprite: "gem" });
    expect(p.components.map((c) => c.type)).toEqual(["RigidBody", "Pickup"]);
    expect(p.children.map((c) => c.id)).toEqual(["inner"]);
  });

  it("reports a missing value and resumes at the next field", () => {
    const r = parse(`${H}prefab P: s {\n  Foo { a: , b: 2 }\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/expected-token"]);
    expect((r.file.decls[0] as PrefabNode).components[0]?.fields.map((f) => f.key)).toEqual(["b"]);
  });

  it("reports a component block missing its closing brace and continues with the next component", () => {
    const r = parse(`${H}prefab P: s {\n  Foo { a: 1\n  Bar { b: 2 }\n}`);
    const codes = r.diagnostics.map((d) => d.code);
    expect(codes).toContain("parse/unclosed-block");
    expect((r.file.decls[0] as PrefabNode).components.map((c) => c.type)).toContain("Bar");
  });

  it("reports a component without a block", () => {
    const r = parse(`${H}prefab P: s {\n  Foo\n  Bar { }\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/expected-token"]);
    expect((r.file.decls[0] as PrefabNode).components.map((c) => c.type)).toEqual(["Foo", "Bar"]);
  });
});

describe("parser: timelines (R10)", () => {
  it("parses tracks with hold keys of any value form", () => {
    const f = ok(
      `${H}timeline t 16f fps=8 loop {\n  ghost.frame  0:0  4:1\n  m.text 0:"OUCH!"\n  m.color 0:r  3:w\n  a.pos 0:1,2\n  empty.x\n}`,
    );
    const t = f.decls[0];
    expect(t?.kind === "timeline" && [t.frames, t.fps, t.loop]).toEqual([16, 8, true]);
    expect(t?.kind === "timeline" && t.tracks.map((x) => `${x.node}.${x.prop}:${x.keys.map((k) => k.frame).join(",")}`)).toEqual([
      "ghost.frame:0,4",
      "m.text:0",
      "m.color:0,3",
      "a.pos:0",
      "empty.x:",
    ]);
  });

  it("is not a loop unless asked", () => {
    expect(ok(`${H}timeline t 4f fps=2 {\n}`).decls[0]).toMatchObject({ loop: false });
  });

  it("requires a length and fps", () => {
    expect(parse(`${H}timeline t fps=2 {\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
    expect(parse(`${H}timeline t 4f {\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
  });

  it("reports a key without a colon", () => {
    expect(parse(`${H}timeline t 4f fps=2 {\n  a.x 0 1:2\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
  });
});

describe("parser: machines (R11)", () => {
  const src = `${H}machine M {
  initial idle
  state idle { play a }
  state low { play a  play b }
  state empty { }
  *    -> hurt on P.isHurt
  idle -> low  when P.hp < 25
  low  -> idle after end
  idle -> low after 500ms
}`;

  it("parses initial, states and every transition kind", () => {
    const m = ok(src).decls[0] as MachineNode;
    expect(m.initials.map((i) => i.name)).toEqual(["idle"]);
    expect(m.states.map((s) => [s.name, s.plays.map((p) => p.name)])).toEqual([
      ["idle", ["a"]],
      ["low", ["a", "b"]],
      ["empty", []],
    ]);
    expect(m.transitions.map((t) => [t.from, t.to, t.trigger.kind])).toEqual([
      ["*", "hurt", "on"],
      ["idle", "low", "when"],
      ["low", "idle", "afterEnd"],
      ["idle", "low", "afterMs"],
    ]);
    expect(m.transitions[3]?.trigger).toEqual({ kind: "afterMs", ms: 500 });
  });

  it("does not read a following `* ->` transition as a multiplication", () => {
    const m = ok(`${H}machine M {\n  initial a\n  state a { }\n  a -> b when P.x\n  * -> a on P.t\n}`).decls[0] as MachineNode;
    expect(m.transitions).toHaveLength(2);
    expect(m.transitions[0]?.trigger.kind === "when" && printExpr(m.transitions[0].trigger.expr)).toBe("P.x");
  });

  it("keeps multiple initial lines for the validator", () => {
    const m = ok(`${H}machine M {\n  initial a\n  initial b\n}`).decls[0] as MachineNode;
    expect(m.initials).toHaveLength(2);
  });

  it("reports transitions without a trigger", () => {
    expect(parse(`${H}machine M {\n  a -> b\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
  });

  it("reports a bad delay", () => {
    expect(parse(`${H}machine M {\n  a -> b after soon\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
  });
});

describe("parser: expressions (R12)", () => {
  const show = (src: string) => printExpr(expr(src));

  it("respects precedence and associativity", () => {
    expect(show("a.b + c.d * 2")).toBe("a.b + c.d * 2");
    expect(show("(a.b + c.d) * 2")).toBe("(a.b + c.d) * 2");
    expect(show("a.b - c.d - e.f")).toBe("a.b - c.d - e.f");
    expect(show("a.b - (c.d - e.f)")).toBe("a.b - (c.d - e.f)");
    expect(show("not a.b == c.d")).toBe("not a.b == c.d");
    expect(show("a.b or c.d and e.f")).toBe("a.b or c.d and e.f");
    expect(show("(a.b or c.d) and e.f")).toBe("(a.b or c.d) and e.f");
  });

  it("builds the expected tree", () => {
    const e = stripSpans(expr("1 + 2 * 3"));
    expect(e).toMatchObject({ kind: "binary", op: "+", left: { kind: "num", value: 1 }, right: { kind: "binary", op: "*" } });
  });

  it("folds negative literals and keeps unary minus on other operands", () => {
    expect(stripSpans(expr("-5"))).toMatchObject({ kind: "num", value: -5 });
    expect(stripSpans(expr("-a.b"))).toMatchObject({ kind: "unary", op: "-" });
    expect(show("a.b - -5")).toBe("a.b - -5");
  });

  it("supports every operator", () => {
    for (const op of ["+", "-", "*", "/", "%", "==", "!=", "<", "<=", ">", ">=", "and", "or"]) {
      expect(show(`a.x ${op} b.y`)).toBe(`a.x ${op} b.y`);
    }
  });

  it("parses true, false and strings", () => {
    expect(stripSpans(expr("true"))).toMatchObject({ kind: "bool", value: true });
    expect(stripSpans(expr('"plain"'))).toMatchObject({ kind: "str", value: "plain" });
  });

  it("parses template strings with interpolated paths", () => {
    const e = stripSpans(expr('"SCORE {Player.score} / {Player.max}!"'));
    expect(e).toMatchObject({
      kind: "template",
      parts: [
        { kind: "text", value: "SCORE " },
        { kind: "path", path: { segments: ["Player", "score"] } },
        { kind: "text", value: " / " },
        { kind: "path", path: { segments: ["Player", "max"] } },
        { kind: "text", value: "!" },
      ],
    });
  });

  it("treats doubled braces as literal braces", () => {
    expect(stripSpans(expr('"a {{b}} c"'))).toMatchObject({ kind: "str", value: "a {b} c" });
  });

  it("reports bad template interpolations", () => {
    const r = parse(`${H}artboard A 8x8 {\n  text t bind "x {1+2} {oops"\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/bad-template", "parse/bad-template"]);
    const r2 = parse(`${H}artboard A 8x8 {\n  text t bind "a } b"\n}`);
    expect(r2.diagnostics.map((d) => d.code)).toEqual(["parse/bad-template"]);
  });

  it("reports missing operands and unclosed parentheses", () => {
    expect(parse(`${H}artboard A 8x8 {\n  text t bind 1 +\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
    expect(parse(`${H}artboard A 8x8 {\n  text t bind (1 + 2\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
    expect(parse(`${H}artboard A 8x8 {\n  text t bind a.\n}`).diagnostics[0]?.code).toBe("parse/expected-token");
  });

  it("does not allow calls", () => {
    expect(parse(`${H}artboard A 8x8 {\n  text t bind f(1)\n}`).diagnostics.length).toBeGreaterThan(0);
  });

  it("reports bad escapes", () => {
    const r = parse(`${H}artboard A 8x8 {\n  text t "a\\qb"\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["lex/bad-escape"]);
    expect(parse(`${H}artboard A 8x8 {\n  text t "\\u{110000}"\n}`).diagnostics.map((d) => d.code)).toEqual(["lex/bad-escape"]);
  });

  it("decodes unicode escapes", () => {
    expect(node('text t "\\u{41}\\t\\\\"').props.text).toEqual({ t: "str", v: "A\t\\" });
  });
});

describe("parser: comments (R13.5)", () => {
  it("attaches leading comments to declarations, nodes and components", () => {
    const f = ok(`// top\n${H}\n// about p\n// second\npalette p { }\n\nartboard A 8x8 {\n  // a node\n  group g {\n    // a component\n    Foo { }\n  }\n}\n// trailing`);
    const p = f.decls[0] as PaletteNode;
    expect(p.comments).toEqual([" about p", " second"]);
    const g = (f.decls[1] as ArtboardNode).nodes[0]!;
    expect(g.comments).toEqual([" a node"]);
    expect(g.components[0]?.comments).toEqual([" a component"]);
    expect(f.headerComments).toEqual([" top"]);
    expect(f.trailingComments).toEqual([" trailing"]);
  });

  it("attaches a trailing same-line comment to the next item", () => {
    const f = ok(`${H}palette a { } // note\npalette b { }`);
    expect((f.decls[1] as PaletteNode).comments).toEqual([" note"]);
  });
});

describe("parser: recovery (R13.2)", () => {
  it("reports several errors in one pass", () => {
    const src = `${H}
palette p {
  a #zz
}
sprite s 2x {
  kk
}
bogus thing
nineslice n { top x }
viewmodel V {
  a: nope
}
artboard A 8x8 {
  rect r at 1,1
}
`;
    const r = parse(src);
    expect(r.diagnostics.length).toBeGreaterThanOrEqual(5);
    expect(r.file.decls.some((d) => d.kind === "artboard")).toBe(true);
    for (let i = 1; i < r.diagnostics.length; i++) {
      const a = r.diagnostics[i - 1]!.span;
      const b = r.diagnostics[i]!.span;
      expect(a.line < b.line || (a.line === b.line && a.col <= b.col)).toBe(true);
    }
  });

  it("recovers from a missing closing brace at the next column-1 declaration", () => {
    const r = parse(`${H}artboard A 8x8 {\n  group g {\n    Foo { }\n\nprefab P: s {\n}\n`);
    expect(r.diagnostics.map((d) => d.code)).toContain("parse/unclosed-block");
    expect(r.file.decls.map((d) => d.kind)).toEqual(["artboard", "prefab"]);
  });

  it("recovers from an unknown top-level declaration", () => {
    const r = parse(`${H}wobble x {\n  stuff\n}\npalette p { }`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/unknown-declaration"]);
    expect(r.file.decls.map((d) => d.kind)).toEqual(["palette"]);
  });

  it("reports stray tokens at the top level", () => {
    const r = parse(`${H}{ }\npalette p { }`);
    expect(r.diagnostics[0]?.code).toBe("parse/unexpected-token");
    expect(r.file.decls).toHaveLength(1);
  });

  it("never loops forever on stray closing braces", () => {
    const r = parse("griddle 1\n}}}}\nartboard A 8x8 {\n}}}\n");
    expect(r.diagnostics.length).toBeGreaterThan(0);
  });

  it("does not report a parser error on top of a lexical error", () => {
    const r = parse(`${H}artboard A 8x8 {\n  rect r at 1,@ size 2x2 fill=k\n}`);
    expect(r.diagnostics.filter((d) => d.span.line === 3 && d.span.col === 15)).toHaveLength(1);
  });

  it("terminates when a declaration head is cut off at the end of the file", () => {
    // Regression: recovery used to step past the EOF token and loop forever.
    for (const tail of ["palette", "palette p", "sprite", "sprite s", "nineslice", "viewmodel", "viewmodel V", "script", "artboard", "artboard A", "prefab", "prefab P", "prefab P:", "timeline", "timeline t 4f fps=", "timeline t 4f", "machine", "machine M", "palette p {", "sprite s 1x1 {", "artboard A 1x1 bg=", "machine M {\n  state", "timeline t 1f fps=1 {\n  a.", "artboard A 1x1 {\n  rect", "artboard A 1x1 {\n  sprite a:"]) {
      const r = parse(`${H}${tail}`);
      expect(r.file.kind, tail).toBe("file");
      expect(r.diagnostics.length, tail).toBeGreaterThan(0);
    }
  });

  it("returns a result for an empty or garbage source", () => {
    expect(parse("").file.decls).toEqual([]);
    expect(() => parse("\u0000\u0001 \uD800 }{][")).not.toThrow();
  });
});

describe("parser: comments before a closing brace (R13.5)", () => {
  const trailing = (decl: unknown): string[] => (decl as { trailingComments: string[] }).trailingComments;

  it("attaches them to the enclosing block of every kind of declaration", () => {
    const f = ok(`${H}palette p {
  k #000000
  // after entries
}
sprite s 1x1 palette=p {
  k
  // after rows
}
nineslice s { top 1 right 1 bottom 1 left 1
  // after margins
}
viewmodel V {
  a: number
  // after props
}
artboard A 8x8 {
  group g
  // after nodes
}
prefab P: s {
  Foo { }
  // after members
}
timeline t 1f fps=1 {
  g.x 0:1
  // after tracks
}
machine M {
  initial a
  state a { play t
    // after plays
  }
  // after items
}`);
    expect(f.decls.map(trailing)).toEqual([
      [" after entries"],
      [" after rows"],
      [" after margins"],
      [" after props"],
      [" after nodes"],
      [" after members"],
      [" after tracks"],
      [" after items"],
    ]);
    const m = f.decls[7] as MachineNode;
    expect(m.states[0]?.trailingComments).toEqual([" after plays"]);
  });

  it("attaches them to nodes and components", () => {
    const n = node("group g {\n  Foo {\n    a: 1\n    // in component\n  }\n  group inner\n  // in node\n}");
    expect(n.trailingComments).toEqual([" in node"]);
    expect(n.components[0]?.trailingComments).toEqual([" in component"]);
    expect(n.children[0]?.trailingComments).toEqual([]);
  });

  it("keeps several comments in order, and a comment on the same line as the brace", () => {
    const n = node("group g {\n  // one\n  // two\n  group x // after x\n  // three\n}");
    expect(n.children[0]?.comments).toEqual([" one", " two"]);
    expect(n.trailingComments).toEqual([" after x", " three"]);
  });

  it("does not take comments that belong to the next declaration", () => {
    const f = ok(`${H}artboard A 8x8 {\n  group g\n}\n// leads the prefab\nprefab P: s {\n}`);
    expect(trailing(f.decls[0])).toEqual([]);
    expect((f.decls[1] as PrefabNode).comments).toEqual([" leads the prefab"]);
  });

  it("gives list items their own leading comments", () => {
    const f = ok(`${H}palette p {
  // entry
  k #000000
}
viewmodel V {
  // prop
  a: number
}
prefab P: s {
  Foo {
    // field
    a: 1
  }
}
timeline t 1f fps=1 {
  // track
  g.x 0:1
}
machine M {
  // initial
  initial a
  // state
  state a { }
  // transition
  a -> a after end
}`);
    const [p, v, pf, t, m] = f.decls as [PaletteNode, never, PrefabNode, never, MachineNode];
    expect(p.entries[0]?.comments).toEqual([" entry"]);
    expect((v as { props: { comments: string[] }[] }).props[0]?.comments).toEqual([" prop"]);
    expect(pf.components[0]?.fields[0]?.comments).toEqual([" field"]);
    expect((t as { tracks: { comments: string[] }[] }).tracks[0]?.comments).toEqual([" track"]);
    expect(m.initials[0]?.comments).toEqual([" initial"]);
    expect(m.states[0]?.comments).toEqual([" state"]);
    expect(m.transitions[0]?.comments).toEqual([" transition"]);
  });

  it("keeps a comment that sits inside a declaration header", () => {
    const f = ok(`${H}artboard A 8x8 // inside header\n{\n  group g\n}`);
    const a = f.decls[0] as ArtboardNode;
    expect([...a.comments, ...a.nodes[0]!.comments, ...a.trailingComments]).toEqual([" inside header"]);
  });

  it("keeps a comment in an unclosed block and still recovers", () => {
    const r = parse(`${H}artboard A 8x8 {\n  group g\n  // lost?\n`);
    expect(r.diagnostics.map((d) => d.code)).toContain("parse/unclosed-block");
    const a = r.file.decls[0] as ArtboardNode;
    expect(a.trailingComments.length + r.file.trailingComments.length).toBe(1);
  });
});

describe("parser: artboard physics settings (physics-rapier)", () => {
  const physics = (body: string) => artboard(`  physics { ${body} }\n  group g`).physics!;

  it("parses every setting", () => {
    expect(stripSpans(physics("gravity 0,300  scale 16  rate 60  layers [default, player, enemy]  deterministic true"))).toEqual({
      kind: "physics",
      gravity: { x: 0, y: 300 },
      scale: 16,
      rate: 60,
      layers: ["default", "player", "enemy"],
      deterministic: true,
      comments: [],
      trailingComments: [],
    });
  });

  it("leaves missing settings null and accepts an empty block", () => {
    expect(physics("")).toMatchObject({ gravity: null, scale: null, rate: null, layers: null, deterministic: null });
    expect(physics("scale 8")).toMatchObject({ scale: 8, gravity: null });
  });

  it("accepts negative gravity, an empty layer list and settings on separate lines", () => {
    const a = artboard("  physics {\n    gravity -5,-10\n    layers []\n    deterministic false\n  }");
    expect(a.physics).toMatchObject({ gravity: { x: -5, y: -10 }, layers: [], deterministic: false });
  });

  it("lets layers use setting names, because the list is bracketed", () => {
    expect(physics("layers [scale, rate, gravity]").layers).toEqual(["scale", "rate", "gravity"]);
  });

  it("is null when the artboard has no block, and nodes still parse after it", () => {
    expect(artboard("  group g").physics).toBeNull();
    const a = artboard("  physics { rate 30 }\n  group g\n  group h");
    expect(a.nodes.map((n) => n.id)).toEqual(["g", "h"]);
  });

  it("keeps comments before the block and before its closing brace", () => {
    const a = artboard("  // the world\n  physics {\n    scale 8\n    // end\n  }");
    expect(a.physics!.comments).toEqual([" the world"]);
    expect(a.physics!.trailingComments).toEqual([" end"]);
  });

  it("reports unknown and repeated settings, a second block and a bad value", () => {
    const codes = (body: string) => parse(`${H}artboard A 8x8 {\n${body}\n}`).diagnostics.map((d) => d.code);
    expect(codes("  physics { wind 3 }")).toEqual(["parse/unexpected-token"]);
    expect(codes("  physics { scale 8  scale 9 }")).toEqual(["parse/unexpected-token"]);
    expect(codes("  physics { }\n  physics { }")).toEqual(["parse/unexpected-token"]);
    expect(codes("  physics { deterministic maybe }")).toEqual(["parse/expected-token"]);
    expect(codes("  physics { gravity 1 }")).toEqual(["parse/expected-token"]);
    expect(codes("  physics { layers [a b] }")).toEqual(["parse/expected-token"]);
  });

  it("does not take a physics block anywhere but an artboard", () => {
    const r = parse(`${H}artboard A 8x8 {\n  group g {\n    physics { }\n  }\n}`);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["parse/unknown-node-type"]);
  });
});
