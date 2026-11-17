/**
 * Node input conditions in machine `when` (spec `grd-language` R11.3, R11.4): `<node>.hovered`, `.pressed`, `.focused`.
 * The parser and printer treat them as ordinary paths; the validator gives them their meaning.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NODE_INPUTS, stripSpans } from "./ast";
import { BUILTIN_SCHEMAS } from "./builtin-schemas";
import type { MachineNode } from "./ast";
import { parse } from "./parser";
import { print } from "./printer";
import { createRegistry } from "./schema";
import { validate } from "./validator";

const REG = createRegistry(BUILTIN_SCHEMAS);

const PRE = `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
}
sprite s 2x2 palette=p {
  kw
  wk
}
viewmodel Menu {
  hovered: bool = false
  hp: number = 5
  hit: trigger
}
artboard A 32x32 {
  rect start_btn at 0,0 size 8x8 fill=k
  group panel {
    rect close_btn at 1,1 size 4x4 fill=w
  }
}
`;

function machine(cond: string): string {
  return `${PRE}machine M {\n  initial a\n  state a { }\n  state b { }\n  a -> b when ${cond}\n  b -> a after end\n}\n`;
}

function analyze(src: string): string[] {
  const { file, diagnostics } = parse(src);
  return [...diagnostics, ...validate(file, REG)].map((d) => `${d.severity} ${d.code}`);
}

describe("node input conditions", () => {
  it("NODE_INPUTS lists the three states", () => {
    expect([...NODE_INPUTS]).toEqual(["hovered", "pressed", "focused"]);
  });

  it("accepts every input of an artboard node, nested nodes included", () => {
    for (const node of ["start_btn", "close_btn", "panel"]) {
      for (const input of NODE_INPUTS) expect(analyze(machine(`${node}.${input}`)), `${node}.${input}`).toEqual([]);
    }
  });

  it("combines with and, or, not and view model reads", () => {
    expect(analyze(machine("start_btn.hovered and not close_btn.pressed or Menu.hp < 3"))).toEqual([]);
    expect(analyze(machine("(start_btn.focused or start_btn.hovered) and Menu.hp >= 1"))).toEqual([]);
  });

  it("a declared view model of that name wins: Menu.hovered is the property", () => {
    expect(analyze(machine("Menu.hovered"))).toEqual([]);
    expect(analyze(machine("Menu.hovered == true"))).toEqual([]);
  });

  it("is a boolean: comparing it with a number is a type error", () => {
    expect(analyze(machine("start_btn.hovered > 1"))).toContain("error grd/expr-type");
  });

  it("reports an unknown node with a suggestion, at the path", () => {
    const src = machine("start_bnt.hovered");
    const { file } = parse(src);
    const found = validate(file, REG).filter((d) => d.code === "grd/expr-unknown-node");
    expect(found).toHaveLength(1);
    expect(found[0]!.hint).toContain("start_btn");
    expect(found[0]!.span.len).toBe("start_bnt.hovered".length);
  });

  it("a prefab child is not an artboard node", () => {
    const src = `${PRE}prefab Gem: s {\n  rect inner at 0,0 size 2x2 fill=k\n}\nmachine M {\n  initial a\n  state a { }\n  a -> a when inner.hovered\n}\n`;
    expect(analyze(src)).toContain("error grd/expr-unknown-node");
  });

  it("is rejected in bindings and templates", () => {
    const bind = `${PRE.replace("group panel {", 'text t bind start_btn.hovered\n  group panel {')}`;
    expect(analyze(bind)).toContain("error grd/expr-input-context");
    const tpl = PRE.replace("group panel {", 'text t bind "{start_btn.pressed}"\n  group panel {');
    expect(analyze(tpl)).toContain("error grd/expr-input-context");
  });

  it("an unknown first segment outside a condition is still an unknown view model", () => {
    const src = PRE.replace("group panel {", "text t bind nope.hovered\n  group panel {");
    expect(analyze(src)).toContain("error grd/expr-unknown-path");
  });

  it("is not a trigger: `on node.pressed` is rejected", () => {
    const src = `${PRE}machine M {\n  initial a\n  state a { }\n  a -> a on start_btn.pressed\n}\n`;
    expect(analyze(src)).toContain("error grd/machine-unknown-trigger");
  });

  it("is not a field of a node that is not an input: start_btn.visible is an unknown view model", () => {
    expect(analyze(machine("start_btn.visible"))).toContain("error grd/expr-unknown-path");
  });
});

const ids = fc.constantFrom("start_btn", "close_btn", "panel");
const inputs = fc.constantFrom(...NODE_INPUTS);

/** A random condition over node inputs and one view model property. */
const condition: fc.Arbitrary<string> = fc.letrec<{ expr: string; leaf: string }>((tie) => ({
  leaf: fc.oneof(
    fc.tuple(ids, inputs).map(([n, i]) => `${n}.${i}`),
    fc.constant("Menu.hp < 3"),
    fc.constant("true"),
  ),
  expr: fc.oneof(
    { depthSize: "small" },
    tie("leaf"),
    tie("expr").map((e) => `not (${e})`),
    fc.tuple(tie("expr"), fc.constantFrom("and", "or"), tie("expr")).map(([l, op, r]) => `(${l}) ${op} (${r})`),
  ),
})).expr;

describe("node input conditions: properties", () => {
  it("validate with no diagnostics, print canonically and round-trip through the parser", () => {
    fc.assert(
      fc.property(condition, (cond) => {
        const src = machine(cond);
        expect(analyze(src)).toEqual([]);
        const first = parse(src).file;
        const printed = print(first, REG);
        const again = parse(printed);
        expect(again.diagnostics).toEqual([]);
        expect(stripSpans(again.file)).toEqual(stripSpans(first));
        expect(print(again.file, REG)).toBe(printed);
        const m = first.decls.find((d): d is MachineNode => d.kind === "machine")!;
        expect(m.transitions[0]!.trigger.kind).toBe("when");
      }),
      { numRuns: 200 },
    );
  });

  it("the same condition in a binding is always rejected, whatever the node", () => {
    fc.assert(
      fc.property(ids, inputs, (n, i) => {
        const src = PRE.replace("group panel {", `text t bind "{${n}.${i}}"\n  group panel {`);
        expect(analyze(src)).toContain("error grd/expr-input-context");
      }),
      { numRuns: 60 },
    );
  });

  it("an id that is not an artboard node is always an unknown node in a condition", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z][a-z0-9_]{0,12}$/), inputs, (n, i) => {
        fc.pre(!["start_btn", "close_btn", "panel", "true", "false", "and", "or", "not", "menu"].includes(n));
        expect(analyze(machine(`${n}.${i}`))).toContain("error grd/expr-unknown-node");
      }),
      { numRuns: 100 },
    );
  });
});
