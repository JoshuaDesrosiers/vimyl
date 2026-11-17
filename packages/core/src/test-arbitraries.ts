/**
 * TEST-ONLY fast-check generators for component schemas and values.
 */
import fc from "fast-check";
import type { ComponentSchema, FieldSchema, FieldType, Value } from "@griddle/lang";
import { Component, type ComponentClass } from "./component";
import { liveFromValue } from "./values";

const key = fc.stringMatching(/^f[a-z][a-zA-Z0-9]{0,7}$/);
const name = fc.stringMatching(/^n_[a-z0-9_]{1,6}$/);
const chars = fc.constantFrom(..."kswgryc.0123456789".split("").filter((c) => c !== "."));
const text = fc.stringOf(fc.constantFrom("a", "b", " ", '"', "\\", "\n", "{", "}", "é", "/", "#", "1"), { maxLength: 10 });
const num = fc.double({ noNaN: true, noDefaultInfinity: true });

const SCALAR_TYPES: FieldType[] = ["number", "int", "bool", "text", "enum", "color", "node", "prefab", "data", "asset", "vec2"];

/** A field schema (with its default) of the given type. */
export function fieldOfType(type: FieldType, k: string): fc.Arbitrary<FieldSchema> {
  switch (type) {
    case "number":
      return fc.tuple(fc.double({ min: -1000, max: 1000, noNaN: true }), fc.boolean(), fc.double({ min: -1000, max: 0, noNaN: true }), fc.double({ min: 0, max: 1000, noNaN: true })).map(([d, ranged, lo, hi]) => {
        const f: FieldSchema = { key: k, type, default: { t: "num", v: ranged ? Math.min(hi, Math.max(lo, d)) : d } };
        if (ranged) {
          f.min = lo;
          f.max = hi;
        }
        return f;
      });
    case "int":
      return fc.tuple(fc.integer({ min: -500, max: 500 }), fc.boolean()).map(([d, ranged]) => {
        const f: FieldSchema = { key: k, type, default: { t: "num", v: d } };
        if (ranged) {
          f.min = -500;
          f.max = 500;
        }
        return f;
      });
    case "bool":
      return fc.boolean().map((b) => ({ key: k, type, default: { t: "bool", v: b } }));
    case "text":
      return text.map((s) => ({ key: k, type, default: { t: "str", v: s } }));
    case "enum":
      return fc.uniqueArray(name, { minLength: 1, maxLength: 4 }).chain((options) =>
        fc.constantFrom(...options).map((d) => ({ key: k, type, default: { t: "ident", v: d } as Value, options })),
      );
    case "color":
      return chars.map((c) => ({ key: k, type, default: { t: "ident", v: c } }));
    case "node":
    case "prefab":
    case "data":
      return name.map((n) => ({ key: k, type, default: { t: "ident", v: n } }));
    case "asset":
      return text.map((s) => ({ key: k, type, default: { t: "str", v: s } }));
    case "vec2":
      return fc.tuple(fc.integer({ min: -999, max: 999 }), fc.integer({ min: -999, max: 999 })).map(([x, y]) => ({ key: k, type, default: { t: "vec", x, y } }));
    case "list":
      return fc.constantFrom<FieldType>("number", "text", "bool", "color").map((of) => ({ key: k, type, of, default: { t: "list", items: [] } as Value }));
  }
}

/** A value that is valid for the field (inside min/max, among the options). */
export function valueOfField(fs: FieldSchema): fc.Arbitrary<Value> {
  switch (fs.type) {
    case "number":
      return fc.double({ min: fs.min ?? -1e6, max: fs.max ?? 1e6, noNaN: true }).map((v) => ({ t: "num", v }));
    case "int":
      return fc.integer({ min: fs.min ?? -1e6, max: fs.max ?? 1e6 }).map((v) => ({ t: "num", v }));
    case "bool":
      return fc.boolean().map((v) => ({ t: "bool", v }));
    case "text":
    case "asset":
      return text.map((v) => ({ t: "str", v }));
    case "enum":
      return fc.constantFrom(...(fs.options ?? ["a"])).map((v) => ({ t: "ident", v }));
    case "color":
      return chars.map((v) => ({ t: "ident", v }));
    case "node":
    case "prefab":
    case "data":
      return name.map((v) => ({ t: "ident", v }));
    case "vec2":
      return fc.tuple(fc.integer({ min: -9999, max: 9999 }), fc.integer({ min: -9999, max: 9999 })).map(([x, y]) => ({ t: "vec", x, y }));
    case "list": {
      const item: FieldSchema = { key: fs.key, type: fs.of ?? "number", default: { t: "num", v: 0 } };
      return fc.array(valueOfField(item), { maxLength: 4 }).map((items) => ({ t: "list", items }));
    }
  }
}

/** A schema with 0 to 8 fields of random types and unique keys. */
export const schemaArb: fc.Arbitrary<ComponentSchema> = fc
  .uniqueArray(key, { minLength: 0, maxLength: 8 })
  .chain((keys) =>
    fc.tuple(...keys.map((k) => fc.constantFrom<FieldType>(...SCALAR_TYPES, "list").chain((t) => fieldOfType(t, k)))).map((fields) => ({
      type: "Dyn",
      category: "Scripts",
      fields,
      source: { script: "./Dyn.ts" },
    })),
  );

/** A schema plus one valid value per field. */
export const schemaWithValues: fc.Arbitrary<{ schema: ComponentSchema; values: Value[] }> = schemaArb.chain((schema) =>
  fc.tuple(...schema.fields.map((f) => valueOfField(f))).map((values) => ({ schema, values })),
);

/** Unknown field entries a block may carry. */
export const extrasArb = fc.uniqueArray(fc.stringMatching(/^x[a-z]{1,6}$/), { maxLength: 3 }).chain((keys) =>
  fc.tuple(...keys.map((k) => fc.oneof(num.map((v) => ({ t: "num", v }) as Value), text.map((v) => ({ t: "str", v }) as Value)).map((value) => ({ key: k, value })))),
);

/** A component class whose field initializers equal the schema defaults. For tests that need a class without decorators. */
export function classFromSchema(schema: ComponentSchema): ComponentClass {
  return class extends Component {
    constructor() {
      super();
      const rec = this as unknown as Record<string, unknown>;
      for (const f of schema.fields) rec[f.key] = liveFromValue(f.default, f, undefined);
    }
  };
}
