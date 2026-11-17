/** `Accessible` is an ordinary `@field` component: its schema equals the built-in one, it validates, registers, and round-trips through `.grd`. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ComponentRegistry, RuntimeRegistry, Scene, deserializeComponent, extractModule, liveFromValue, serializeComponent, type CoreDiagnostic } from "@griddle/core";
import { BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, parse, print, validate, valuesEqual, type Value } from "@griddle/lang";
import { valueOfField } from "../../core/src/test-arbitraries";
import { addNode, fileWithComponent } from "../../core/src/test-support";
import { Accessible, ROLES, ANNOUNCE_MODES } from "./accessible";
import { A11Y_COMPONENTS, a11yComponents, registerA11y } from "./register";

const SCHEMA = BUILTIN_SCHEMAS.find((s) => s.type === "Accessible")!;

describe("schema", () => {
  it("extracted from the real class it equals BUILTIN_SCHEMAS, field for field", () => {
    const { classes, diagnostics } = extractModule(a11yComponents, { source: "builtin" });
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
    expect(classes.map((c) => c.name)).toEqual([...A11Y_COMPONENTS]);
    expect(classes[0]!.schema).toEqual(SCHEMA);
  });

  it("has the fields the requirements and design name, with their defaults", () => {
    const defaults = Object.fromEntries(SCHEMA.fields.map((f) => [f.key, (f.default as { v: unknown }).v]));
    expect(defaults).toEqual({ role: "none", label: "", description: "", announce: "off", tabIndex: 0, hidden: false, valueMin: 0, valueMax: 100, checked: false });
    expect(SCHEMA.fields.find((f) => f.key === "role")!.options).toEqual([...ROLES]);
    expect(SCHEMA.fields.find((f) => f.key === "announce")!.options).toEqual([...ANNOUNCE_MODES]);
    expect([...ROLES]).toEqual(["none", "button", "progressbar", "slider", "checkbox", "text", "heading", "dialog", "img"]);
    expect(SCHEMA.category).toBe("Accessibility");
  });

  it("a node holds at most one", () => {
    expect(Accessible.unique).toBe(true);
  });

  it("registerA11y registers it with its schema in a runtime registry, and tells you when the schema is missing", () => {
    const registry = new RuntimeRegistry();
    registerA11y(registry);
    expect(registry.get("Accessible")!.ctor).toBe(Accessible);
    expect(registry.get("Accessible")!.schema).toBe(SCHEMA);
    expect(() => registerA11y(new RuntimeRegistry(), [])).toThrow(/no schema for a11y component/);
  });

  it("the example from the design validates, and a wrong value is an error, not a crash", () => {
    const ok = parse(`griddle 1\nartboard A 8x8 {\n  group g {\n    Accessible { role: progressbar  label: "Health" }\n  }\n}\n`);
    expect(ok.diagnostics).toEqual([]);
    expect(validate(ok.file, createRegistry(BUILTIN_SCHEMAS)).map(formatDiagnostic)).toEqual([]);
    const bad = parse(`griddle 1\nartboard A 8x8 {\n  group g {\n    Accessible { role: bold  announce: loud  tabIndex: -1 }\n  }\n}\n`);
    const codes = validate(bad.file, createRegistry(BUILTIN_SCHEMAS)).map((d) => d.code);
    expect(codes.length).toBe(3);
  });
});

describe("serialization", () => {
  it("property: serialize -> .grd -> parse -> deserialize is the identity", () => {
    const arb = fc.tuple(...SCHEMA.fields.map((f) => valueOfField(f))).map((values) => values as Value[]);
    fc.assert(
      fc.property(arb, fc.boolean(), (values, disabled) => {
        const registry = new ComponentRegistry();
        registry.registerModule(a11yComponents, { source: "builtin" });
        const scene = new Scene({ registry });
        const node = addNode(scene, "g");
        const c = node.addComponent(Accessible)!;
        const rec = c as unknown as Record<string, unknown>;
        SCHEMA.fields.forEach((f, i) => (rec[f.key] = liveFromValue(values[i]!, f, rec[f.key])));
        c.enabled = !disabled;
        const block = serializeComponent(c);
        const text = print(fileWithComponent(block), createRegistry([SCHEMA]));
        const parsed = parse(text);
        expect(parsed.diagnostics).toEqual([]);
        const decl = parsed.file.decls[0];
        const back = decl?.kind === "artboard" ? decl.nodes[0]!.components[0]! : null;
        const problems: CoreDiagnostic[] = [];
        const read = deserializeComponent(SCHEMA, back!, problems);
        expect(problems).toEqual([]);
        expect(read.enabled).toBe(!disabled);
        read.values.forEach((v, i) => expect(valuesEqual(v, values[i]!), SCHEMA.fields[i]!.key).toBe(true));
      }),
      { numRuns: 150 },
    );
  });
});
