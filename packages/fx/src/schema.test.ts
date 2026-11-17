/**
 * The fx components are ordinary components: their fields extract to the schemas in `@griddle/lang`'s
 * `BUILTIN_SCHEMAS`, register in a registry, validate in `.grd` files, and survive serialize -> `.grd` -> parse -> deserialize.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ComponentRegistry, RuntimeRegistry, Scene, deserializeComponent, extractModule, liveFromValue, serializeComponent, type CoreDiagnostic } from "@griddle/core";
import { BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, parse, print, validate, valuesEqual, type Value } from "@griddle/lang";
import { valueOfField } from "../../core/src/test-arbitraries";
import { addNode, fileWithComponent } from "../../core/src/test-support";
import { PALETTE } from "./test-support";
import { FX_COMPONENTS, FX_DIAGNOSTIC_CODES, fxComponents, registerFx } from "./index";

const CATEGORIES = ["Effects", "Behaviour", "Camera", "Post-processing"];
const BUILTIN_FX = BUILTIN_SCHEMAS.filter((s) => CATEGORIES.includes(s.category));

function fxRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerModule(fxComponents, { source: "builtin" });
  return registry;
}

describe("schemas", () => {
  it("extracted from the real classes they equal BUILTIN_SCHEMAS, field for field", () => {
    const { classes, diagnostics } = extractModule(fxComponents, { source: "builtin" });
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
    expect(classes.map((c) => c.name).sort()).toEqual([...FX_COMPONENTS].sort());
    for (const c of classes) {
      const expected = BUILTIN_SCHEMAS.find((s) => s.type === c.name);
      expect(expected, `${c.name} is missing from BUILTIN_SCHEMAS`).toBeDefined();
      expect(c.schema).toEqual(expected);
    }
  });

  it("every fx entry of BUILTIN_SCHEMAS has a class, and the names list is the same set", () => {
    expect(BUILTIN_FX.map((s) => s.type).sort()).toEqual([...FX_COMPONENTS].sort());
    expect(Object.keys(fxComponents).sort()).toEqual([...FX_COMPONENTS].sort());
  });

  it("the defaults are the design's (and the mockup's)", () => {
    const defaults = (type: string): Record<string, unknown> =>
      Object.fromEntries(BUILTIN_SCHEMAS.find((s) => s.type === type)!.fields.map((f) => [f.key, f.default.t === "list" ? [] : (f.default as { v: unknown }).v]));
    expect(defaults("HitFlash")).toEqual({ color: "r", frames: 4, respectReducedMotion: true });
    expect(defaults("ParticleBurst")).toEqual({ count: 8, color: "y", speed: 40, life: 0.5, gravity: 150 });
    expect(defaults("DamageTrail")).toEqual({ color: "r", hold: 350, rate: 45 });
    expect(defaults("Lifetime")).toEqual({ seconds: 5, blinkLast: 1, respectReducedMotion: true });
    expect(defaults("SineMotion")).toEqual({ speedX: -30, amplitude: 3, frequency: 2 });
    expect(defaults("Camera")).toEqual({ width: 96, height: 64, pixelSnap: true, background: "k" });
    expect(defaults("CameraFollow")).toEqual({ target: "ghost", deadzone: 8, bounds: [] });
    expect(defaults("CameraShake")).toEqual({ amplitude: 2, decay: 10, respectReducedMotion: true });
    expect(defaults("Scanlines")).toEqual({ strength: 0.25 });
    expect(defaults("DitherVignette")).toEqual({ radius: 0.7, softness: 0.6 });
    expect(defaults("PaletteLock")).toEqual({ palette: "artboard" });
    expect(defaults("Outline")).toEqual({ color: "p" });
  });

  it("the ranges the requirements name are in the schema (frames at most 10, particles 1 to 64)", () => {
    const field = (type: string, key: string) => BUILTIN_SCHEMAS.find((s) => s.type === type)!.fields.find((f) => f.key === key)!;
    expect(field("HitFlash", "frames")).toMatchObject({ type: "int", min: 1, max: 10 });
    expect(field("ParticleBurst", "count")).toMatchObject({ type: "int", min: 1, max: 64 });
    expect(field("Scanlines", "strength")).toMatchObject({ min: 0, max: 1 });
  });

  it("every component that moves or flashes the picture has `respectReducedMotion`, default true", () => {
    for (const type of ["HitFlash", "Lifetime", "CameraShake"]) {
      expect(BUILTIN_SCHEMAS.find((s) => s.type === type)!.fields.find((f) => f.key === "respectReducedMotion")).toMatchObject({
        type: "bool",
        default: { t: "bool", v: true },
      });
    }
  });

  it("categories match the editor's menu, and the post effects share the Post-processing one", () => {
    const cat = (type: string): string => BUILTIN_SCHEMAS.find((s) => s.type === type)!.category;
    expect(["HitFlash", "ParticleBurst", "DamageTrail"].map(cat)).toEqual(["Effects", "Effects", "Effects"]);
    expect(["Lifetime", "SineMotion"].map(cat)).toEqual(["Behaviour", "Behaviour"]);
    expect(["Camera", "CameraFollow", "CameraShake"].map(cat)).toEqual(["Camera", "Camera", "Camera"]);
    expect(["Scanlines", "DitherVignette", "PaletteLock", "Outline"].map(cat)).toEqual(Array(4).fill("Post-processing"));
  });

  it("every `.grd` line the examples use validates against them", () => {
    const src = `griddle 1
${PALETTE}artboard A 96x64 {
  camera main {
    Camera { width: 64  height: 48  pixelSnap: false  background: s }
    CameraShake { amplitude: 3  decay: 6  respectReducedMotion: false }
    CameraFollow { target: a  deadzone: 4  bounds: [0, 0, 320, 64] }
    Scanlines { strength: 0.18 }
    DitherVignette disabled { radius: 0.5 }
    PaletteLock { palette: dusk }
    Outline { color: p }
  }
  progress a: fill bind 0.5 { DamageTrail { hold: 200  rate: 30 } }
  sprite b: gem at 1,1 { HitFlash { frames: 6 }  ParticleBurst { count: 12  gravity: 90 }  Lifetime { seconds: 2  blinkLast: 0.5 }  SineMotion { } }
}
`;
    const { file, diagnostics } = parse(src);
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
    expect(validate(file, createRegistry(BUILTIN_SCHEMAS)).filter((d) => d.severity === "error").map(formatDiagnostic)).toEqual([]);
  });

  it("a wrong value is a validation error, not a crash", () => {
    const { file } = parse(`griddle 1\nartboard A 8x8 {\n  group g {\n    HitFlash { frames: 11 }\n    ParticleBurst { count: 0 }\n    Scanlines { strength: 2 }\n  }\n}\n`);
    const codes = validate(file, createRegistry(BUILTIN_SCHEMAS)).map((d) => d.code);
    expect(codes.filter((c) => c === "grd/field-range").length).toBe(3);
  });
});

describe("registration", () => {
  it("registerFx registers every component with its schema in a runtime registry", () => {
    const registry = new RuntimeRegistry();
    registerFx(registry);
    expect(registry.all().map((i) => i.name).sort()).toEqual([...FX_COMPONENTS].sort());
    const hf = registry.get("HitFlash")!;
    expect(hf.ctor).toBe(fxComponents.HitFlash);
    expect(hf.schema.fields.map((f) => f.key)).toEqual(["color", "frames", "respectReducedMotion"]);
    expect(registry.get("Scanlines")!.schema.category).toBe("Post-processing");
  });

  it("registerFx tells you when a schema is missing", () => {
    expect(() => registerFx(new RuntimeRegistry(), [])).toThrow(/no schema for fx component/);
  });

  it("a ComponentRegistry can register the module and sees the same schemas", () => {
    expect(fxRegistry().schemas().map((s) => s.type).sort()).toEqual([...FX_COMPONENTS].sort());
  });

  it("PostEffect is the base of the post components but not a component itself", () => {
    expect(Object.keys(fxComponents)).not.toContain("PostEffect");
  });
});

describe("serialization of fx components", () => {
  it("property: serialize -> .grd -> parse -> deserialize is the identity for every fx schema and value", () => {
    const schemaArb = fc.constantFrom(...BUILTIN_FX);
    const arb = schemaArb.chain((schema) => fc.tuple(...schema.fields.map((f) => valueOfField(f))).map((values) => ({ schema, values: values as Value[] })));
    fc.assert(
      fc.property(arb, fc.boolean(), ({ schema, values }, disabled) => {
        const registry = fxRegistry();
        const scene = new Scene({ registry });
        const node = addNode(scene, "g");
        const info = registry.get(schema.type)!;
        const c = node.addComponent(info.ctor)!;
        const rec = c as unknown as Record<string, unknown>;
        schema.fields.forEach((f, i) => (rec[f.key] = liveFromValue(values[i]!, f, rec[f.key])));
        c.enabled = !disabled;
        const block = serializeComponent(c);
        const text = print(fileWithComponent(block), createRegistry([schema]));
        const parsed = parse(text);
        expect(parsed.diagnostics).toEqual([]);
        const decl = parsed.file.decls[0];
        const back = decl?.kind === "artboard" ? decl.nodes[0]!.components[0]! : null;
        const problems: CoreDiagnostic[] = [];
        const read = deserializeComponent(schema, back!, problems);
        expect(problems).toEqual([]);
        expect(read.enabled).toBe(!disabled);
        read.values.forEach((v, i) => expect(valuesEqual(v, values[i]!), `${schema.type}.${schema.fields[i]!.key}`).toBe(true));
      }),
      { numRuns: 200 },
    );
  });
});

describe("diagnostic codes", () => {
  it("the list names every code the sources emit, and only those", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const dir = new URL(".", import.meta.url);
    const found = new Set<string>();
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".ts") || f.endsWith(".test.ts") || f === "test-support.ts") continue;
      for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/["'`](fx\/[a-z-]+)["'`]/g)) found.add(m[1]!);
    }
    expect([...found].sort()).toEqual([...FX_DIAGNOSTIC_CODES].sort());
  });
});

