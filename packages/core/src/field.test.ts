import { describe, expect, it } from "vitest";
import { Component, ComponentRegistry, extractClass, extractModule, extractSchema, field, getFieldMetas } from "./index";

class Mover extends Component {
  @field({ min: 0, max: 200, step: 2, tooltip: "px / s" }) speed = 48;
  @field() loop = true;
  @field() label = "hi";
  @field() offset = { x: 1, y: 2 };
  @field({ type: "int", min: 1 }) lives = 3;
  @field({ type: "enum", options: ["a", "b"] }) mode = "b";
  @field({ type: "color" }) tint = "r";
  @field({ type: "list", of: "number" }) weights = [1, 2];
  @field({ type: "node" }) target!: unknown;
  @field({ type: "node", default: "ghost" }) other!: unknown;
  @field({ type: "prefab" }) gem!: unknown;
  @field({ type: "data" }) player!: unknown;
  @field({ type: "asset" }) icon = "./art/icon.png";
  notAField = 5;
  update() {
    throw new Error("lifecycle must not run during extraction");
  }
  awake() {
    throw new Error("lifecycle must not run during extraction");
  }
}

class Child extends Mover {
  @field() extra = 7;
  @field({ min: 10 }) speed = 60;
}

describe("@field", () => {
  it("records declared fields in order, parents first", () => {
    expect(getFieldMetas(Mover).map((f) => f.key)).toEqual([
      "speed", "loop", "label", "offset", "lives", "mode", "tint", "weights", "target", "other", "gem", "player", "icon",
    ]);
  });

  it("subclass fields extend and override without touching the parent", () => {
    expect(getFieldMetas(Child).map((f) => f.key).slice(-1)).toEqual(["extra"]);
    expect(getFieldMetas(Child).find((f) => f.key === "speed")?.opts.min).toBe(10);
    expect(getFieldMetas(Mover).find((f) => f.key === "speed")?.opts.min).toBe(0);
    expect(getFieldMetas(Mover).some((f) => f.key === "extra")).toBe(false);
  });
});

describe("extractSchema (R3.1, R3.2, R3.3)", () => {
  const [schema] = extractSchema({ Mover });

  it("infers number, bool, text and vec2 from initializers", () => {
    const byKey = new Map(schema!.fields.map((f) => [f.key, f]));
    expect(byKey.get("speed")).toEqual({ key: "speed", type: "number", default: { t: "num", v: 48 }, min: 0, max: 200, step: 2, tooltip: "px / s" });
    expect(byKey.get("loop")?.type).toBe("bool");
    expect(byKey.get("label")).toMatchObject({ type: "text", default: { t: "str", v: "hi" } });
    expect(byKey.get("offset")).toMatchObject({ type: "vec2", default: { t: "vec", x: 1, y: 2 } });
  });

  it("honors explicit types, options and list item types", () => {
    const byKey = new Map(schema!.fields.map((f) => [f.key, f]));
    expect(byKey.get("lives")).toMatchObject({ type: "int", min: 1 });
    expect(byKey.get("mode")).toMatchObject({ type: "enum", options: ["a", "b"], default: { t: "ident", v: "b" } });
    expect(byKey.get("tint")).toMatchObject({ type: "color", default: { t: "ident", v: "r" } });
    expect(byKey.get("weights")).toMatchObject({ type: "list", of: "number", default: { t: "list", items: [{ t: "num", v: 1 }, { t: "num", v: 2 }] } });
    expect(byKey.get("icon")).toMatchObject({ type: "asset", default: { t: "str", v: "./art/icon.png" } });
  });

  it("gives reference fields without an initializer a default by name", () => {
    const byKey = new Map(schema!.fields.map((f) => [f.key, f]));
    expect(byKey.get("target")?.default).toEqual({ t: "ident", v: "" });
    expect(byKey.get("other")?.default).toEqual({ t: "ident", v: "ghost" });
    expect(byKey.get("gem")?.default).toEqual({ t: "ident", v: "Gem" });
    expect(byKey.get("player")?.default).toEqual({ t: "ident", v: "Player" });
  });

  it("skips properties without @field and never runs lifecycle hooks", () => {
    expect(schema!.fields.some((f) => f.key === "notAField")).toBe(false);
    expect(schema!.type).toBe("Mover");
    expect(schema!.category).toBe("Scripts");
  });

  it("extracts every exported component class and ignores other exports", () => {
    const schemas = extractSchema({ Mover, Child, helper: () => 1, value: 3 });
    expect(schemas.map((s) => s.type)).toEqual(["Mover", "Child"]);
    expect(schemas[1]!.fields.find((f) => f.key === "speed")?.default).toEqual({ t: "num", v: 60 });
  });

  it("takes source and category from the options and the class", () => {
    class Burst extends Component {
      static category = "Effects";
      @field() count = 8;
    }
    expect(extractSchema({ Burst }, { source: "builtin" })[0]).toMatchObject({ category: "Effects", source: "builtin" });
    expect(extractSchema({ Burst }, { category: "Other", source: { script: "./Burst.ts" } })[0]).toMatchObject({
      category: "Other",
      source: { script: "./Burst.ts" },
    });
  });
});

describe("extraction diagnostics", () => {
  it("reports fields it cannot type instead of throwing", () => {
    class Bad extends Component {
      @field() nothing!: number;
      @field({ type: "int" }) half = 1.5;
      @field({ type: "enum" }) mode = "a";
      @field({ type: "enum", options: ["x"] }) wrong = "y";
      @field({ type: "color" }) longColor = "red";
      @field({ type: "list" }) items = [] as number[];
      @field({ min: 5 }) low = 1;
      @field() good = 1;
    }
    const { classes, diagnostics } = extractModule({ Bad });
    expect(classes[0]!.schema.fields.map((f) => f.key)).toEqual(["low", "good"]);
    const codes = diagnostics.map((d) => `${d.severity}:${d.message}`);
    expect(codes.some((m) => m.includes("`nothing` has no initializer"))).toBe(true);
    expect(codes.some((m) => m.includes("`half` is int but starts at 1.5"))).toBe(true);
    expect(codes.some((m) => m.includes("enum field `mode` needs options"))).toBe(true);
    expect(codes.some((m) => m.includes("`wrong`"))).toBe(true);
    expect(codes.some((m) => m.includes("`longColor`"))).toBe(true);
    expect(codes.some((m) => m.includes("`items` needs an item type"))).toBe(true);
    expect(codes.some((m) => m.startsWith("warning:") && m.includes("`low` starts at 1, below its minimum 5"))).toBe(true);
  });

  it("reports static and private fields", () => {
    class Odd extends Component {
      @field() static shared = 1;
      @field() #secret = 2;
      get secret() {
        return this.#secret;
      }
    }
    const { diagnostics } = extractClass("Odd", Odd);
    expect(diagnostics.map((d) => d.message).join("\n")).toMatch(/static/);
    expect(diagnostics.map((d) => d.message).join("\n")).toMatch(/private/);
  });

  it("reports a constructor that throws", () => {
    class Boom extends Component {
      @field() n = (() => {
        throw new Error("nope");
      })();
    }
    const r = extractClass("Boom", Boom);
    expect(r.constructed).toBe(false);
    expect(r.diagnostics[0]!.message).toContain("nope");
  });
});

describe("registry", () => {
  it("computes hook masks once per class and exposes lang-level schemas", () => {
    const registry = new ComponentRegistry();
    registry.registerModule({ Mover });
    const info = registry.get("Mover")!;
    expect(info.mask & 8).toBeTruthy(); // update
    expect(info.mask & 2).toBe(0); // start
    expect(registry.toSchemaRegistry().get("Mover")).toBe(info.schema);
  });
});
