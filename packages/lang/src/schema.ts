/**
 * Component schema registry types and helpers.
 *
 * A schema describes the serialized fields of one component: built-ins and user scripts
 * register the same shape. The validator checks field values against it and the printer
 * uses it to elide default values and to order fields.
 */
import type { ComponentFieldNode, Value } from "./ast";

/** Field types the inspector and the validator understand. */
export type FieldType =
  | "number"
  | "int"
  | "bool"
  | "text"
  | "enum"
  | "color"
  | "node"
  | "prefab"
  | "data"
  | "asset"
  | "vec2"
  | "list";

/**
 * One serialized field. `min`/`max` apply to `number`/`int` (and to numeric list items), `step` is the
 * inspector's increment for numbers, `options` applies to `enum`, `of` to `list`.
 */
export interface FieldSchema {
  key: string;
  type: FieldType;
  default: Value;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  of?: FieldType;
  tooltip?: string;
}

/** Where a component comes from: the built-in set or a user script (its path as written in `script "..."`). */
export type SchemaSource = "builtin" | { script: string };

/** Serialized shape of one component type. */
export interface ComponentSchema {
  type: string;
  category: string;
  fields: FieldSchema[];
  source: SchemaSource;
}

/** Lookup from component type name to schema. */
export type SchemaRegistry = ReadonlyMap<string, ComponentSchema>;

/**
 * Builds a registry from a list of schemas. Later entries replace earlier ones with the same type.
 *
 * @example
 * const registry = createRegistry([...BUILTIN_SCHEMAS, ...scriptSchemas]);
 */
export function createRegistry(...groups: Iterable<ComponentSchema>[]): Map<string, ComponentSchema> {
  const map = new Map<string, ComponentSchema>();
  for (const group of groups) for (const s of group) map.set(s.type, s);
  return map;
}

/**
 * Structural equality of two values. Numbers compare with `Object.is`, so `-0` and `0` differ,
 * which keeps default elision lossless.
 *
 * @example
 * valuesEqual({ t: "num", v: 1 }, { t: "num", v: 1 }); // true
 */
export function valuesEqual(a: Value, b: Value): boolean {
  switch (a.t) {
    case "num":
      return b.t === "num" && Object.is(a.v, b.v);
    case "bool":
      return b.t === "bool" && a.v === b.v;
    case "ident":
      return b.t === "ident" && a.v === b.v;
    case "str":
      return b.t === "str" && a.v === b.v;
    case "vec":
      return b.t === "vec" && Object.is(a.x, b.x) && Object.is(a.y, b.y);
    case "list": {
      if (b.t !== "list" || a.items.length !== b.items.length) return false;
      for (let i = 0; i < a.items.length; i++) {
        if (!valuesEqual(a.items[i]!, b.items[i]!)) return false;
      }
      return true;
    }
  }
}

/**
 * Returns the full set of field values for a component: written values where present
 * (the first occurrence of a key wins), schema defaults otherwise. Fields that are not in
 * the schema are not included.
 *
 * @example
 * applyDefaults(schema, component).speed; // { t: "num", v: 48 } when `speed` was elided
 */
export function applyDefaults(
  schema: ComponentSchema,
  fields: readonly Pick<ComponentFieldNode, "key" | "value">[],
): Record<string, Value> {
  // A null prototype keeps a field named `__proto__` an ordinary property.
  const out = Object.create(null) as Record<string, Value>;
  for (const f of schema.fields) out[f.key] = f.default;
  const seen = new Set<string>();
  for (const f of fields) {
    if (seen.has(f.key)) continue;
    seen.add(f.key);
    if (Object.prototype.hasOwnProperty.call(out, f.key)) out[f.key] = f.value;
  }
  return out;
}

/** Normalizes a script path for comparison: backslashes become `/` and a leading `./` is dropped. */
export function normalizeScriptPath(path: string): string {
  let p = path.replace(/\\/g, "/");
  while (p.startsWith("./")) p = p.slice(2);
  return p;
}
