/**
 * Schema extraction: `@field` metadata plus the class initializers become a `ComponentSchema`.
 *
 * The default of every field is captured by constructing the class once against a throwaway
 * scene. Only field initializers and the constructor run; no lifecycle hook is called, so
 * `awake`, `start` and `update` never execute during extraction.
 */
import type { ComponentSchema, FieldSchema, FieldType, SchemaSource, Value } from "@griddle/lang";
import { ZERO_SPAN } from "@griddle/lang";
import { Component, construct, type ClassInfo, type ComponentClass } from "./component";
import { getFieldMetas, type FieldMeta } from "./field";
import { Scene } from "./scene";
import type { CoreDiagnostic } from "./types";
import { isRefType, valueFromLive } from "./values";

/** Options of the extraction functions. */
export interface ExtractOptions {
  /** Where the component comes from. Default `{ script: "" }`. Built-ins pass `"builtin"`. */
  source?: SchemaSource;
  /** Category shown in the inspector's add menu. Default: the class's `static category`, else `"Scripts"`. */
  category?: string;
}

/** One component class found in a module. */
export interface ExtractedClass {
  name: string;
  ctor: ComponentClass;
  schema: ComponentSchema;
}

function problem(name: string, message: string, hint?: string): CoreDiagnostic {
  const d: CoreDiagnostic = { severity: "error", code: "core/field-schema", message: `\`${name}\`: ${message}`, span: ZERO_SPAN, component: name };
  if (hint !== undefined) d.hint = hint;
  return d;
}

function isVec(x: unknown): x is { x: number; y: number } {
  return typeof x === "object" && x !== null && typeof (x as { x?: unknown }).x === "number" && typeof (x as { y?: unknown }).y === "number";
}

function inferType(raw: unknown): FieldType | null {
  if (typeof raw === "number") return "number";
  if (typeof raw === "boolean") return "bool";
  if (typeof raw === "string") return "text";
  if (Array.isArray(raw)) return "list";
  if (isVec(raw)) return "vec2";
  return null;
}

function capitalize(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

/** Builds one field schema, or the reason it cannot be built. */
function buildField(meta: FieldMeta, raw: unknown): { field: FieldSchema; warning?: string } | { error: string; hint?: string } {
  const o = meta.opts;
  const key = meta.key;
  const type = o.type ?? inferType(raw);
  if (type === null) {
    return { error: `field \`${key}\` has no initializer to infer a type from`, hint: `write @field({ type: "node" }) (or prefab, data, asset), or give it an initial value` };
  }
  let def: Value;
  let of: FieldType | undefined;
  switch (type) {
    case "number":
    case "int":
      if (typeof raw !== "number" || !Number.isFinite(raw)) return { error: `field \`${key}\` is ${type} but its initial value is not a finite number` };
      if (type === "int" && !Number.isInteger(raw)) return { error: `field \`${key}\` is int but starts at ${raw}`, hint: "use a whole number" };
      def = { t: "num", v: raw };
      break;
    case "bool":
      if (typeof raw !== "boolean") return { error: `field \`${key}\` is bool but its initial value is not true or false` };
      def = { t: "bool", v: raw };
      break;
    case "text":
      if (typeof raw !== "string") return { error: `field \`${key}\` is text but its initial value is not a string` };
      def = { t: "str", v: raw };
      break;
    case "enum": {
      if (o.options === undefined || o.options.length === 0) return { error: `enum field \`${key}\` needs options`, hint: `write @field({ type: "enum", options: ["a", "b"] })` };
      if (typeof raw !== "string" || !o.options.includes(raw)) return { error: `enum field \`${key}\` starts at a value that is not one of ${o.options.join(", ")}` };
      def = { t: "ident", v: raw };
      break;
    }
    case "color":
      if (typeof raw !== "string" || raw.length !== 1) return { error: `color field \`${key}\` must start at one palette char` };
      def = { t: "ident", v: raw };
      break;
    case "vec2":
      if (!isVec(raw)) return { error: `vec2 field \`${key}\` must start at { x, y }` };
      def = { t: "vec", x: raw.x, y: raw.y };
      break;
    case "list": {
      if (!Array.isArray(raw)) return { error: `list field \`${key}\` must start at an array` };
      of = o.of ?? inferType(raw[0]) ?? undefined;
      if (of === undefined) return { error: `list field \`${key}\` needs an item type`, hint: `write @field({ type: "list", of: "number" })` };
      const itemField: FieldSchema = { key, type: of, default: { t: "num", v: 0 } };
      const items: Value[] = [];
      for (const it of raw as unknown[]) {
        const v = valueFromLive(it, itemField, undefined);
        if (v === null) return { error: `list field \`${key}\` has an item that is not a ${of}` };
        items.push(v);
      }
      def = { t: "list", items };
      break;
    }
    case "node":
    case "prefab":
    case "data":
    case "asset": {
      const name =
        typeof raw === "string"
          ? raw
          : o.default !== undefined
            ? o.default
            : type === "data" || type === "prefab"
              ? capitalize(key)
              : "";
      def = type === "asset" ? { t: "str", v: name } : { t: "ident", v: name };
      break;
    }
  }
  const field: FieldSchema = { key, type, default: def };
  if (o.min !== undefined) field.min = o.min;
  if (o.max !== undefined) field.max = o.max;
  if (o.step !== undefined) field.step = o.step;
  if (o.options !== undefined) field.options = [...o.options];
  if (of !== undefined) field.of = of;
  if (o.tooltip !== undefined) field.tooltip = o.tooltip;
  if (isRefType(type) && o.of !== undefined) return { field, warning: `\`of\` only applies to list fields; ignored on \`${key}\`` };
  if (def.t === "num") {
    if (field.min !== undefined && def.v < field.min) return { field, warning: `\`${key}\` starts at ${def.v}, below its minimum ${field.min}` };
    if (field.max !== undefined && def.v > field.max) return { field, warning: `\`${key}\` starts at ${def.v}, above its maximum ${field.max}` };
  }
  return { field };
}

/**
 * Extracts the schema of one component class.
 *
 * @example
 * const { schema, diagnostics } = extractClass("PlayerController", PlayerController, {});
 */
export function extractClass(
  name: string,
  ctor: ComponentClass,
  options: ExtractOptions = {},
): { schema: ComponentSchema; diagnostics: CoreDiagnostic[]; constructed: boolean } {
  const diagnostics: CoreDiagnostic[] = [];
  const category = options.category ?? (ctor as unknown as { category?: string }).category ?? "Scripts";
  const schema: ComponentSchema = { type: name, category, fields: [], source: options.source ?? { script: "" } };
  const metas = getFieldMetas(ctor);

  let raw: Record<string, unknown> = {};
  try {
    const stub = new Scene({ capacity: 4 });
    const node = stub.createNode("group", "stub", stub.root);
    const info: ClassInfo = { name, ctor, mask: 0, unique: false, schema };
    raw = construct(info, node) as unknown as Record<string, unknown>;
  } catch (e) {
    diagnostics.push(problem(name, `constructing the class to read its defaults threw: ${e instanceof Error ? e.message : String(e)}`));
    return { schema, diagnostics, constructed: false };
  }

  for (const meta of metas) {
    if (meta.problem !== undefined) {
      diagnostics.push(problem(name, meta.problem));
      continue;
    }
    const built = buildField(meta, raw[meta.key]);
    if ("error" in built) {
      diagnostics.push(problem(name, built.error, built.hint));
      continue;
    }
    if (built.warning !== undefined) diagnostics.push({ ...problem(name, built.warning), severity: "warning" });
    schema.fields.push(built.field);
  }
  return { schema, diagnostics, constructed: true };
}

function isComponentClass(v: unknown): v is ComponentClass {
  return typeof v === "function" && (v as { prototype?: unknown }).prototype instanceof Component;
}

/**
 * Finds every exported component class of a module and extracts its schema. No lifecycle
 * method runs.
 *
 * @example
 * const { classes, diagnostics } = extractModule(await import("./scripts/Spawner"), { source: { script: "./scripts/Spawner.ts" } });
 */
export function extractModule(
  mod: Readonly<Record<string, unknown>>,
  options: ExtractOptions = {},
): { classes: ExtractedClass[]; diagnostics: CoreDiagnostic[] } {
  const classes: ExtractedClass[] = [];
  const diagnostics: CoreDiagnostic[] = [];
  for (const name of Object.keys(mod)) {
    const v = mod[name];
    if (!isComponentClass(v)) continue;
    const r = extractClass(name, v, options);
    classes.push({ name, ctor: v, schema: r.schema });
    diagnostics.push(...r.diagnostics);
  }
  return { classes, diagnostics };
}

/**
 * `extractSchema(moduleExports)`: the schema of every exported `Component` subclass.
 * Problems are dropped here; use {@link extractModule} to get the diagnostics.
 *
 * @example
 * const schemas = extractSchema(await import("./scripts/Pickup"));
 * schemas[0].fields.map((f) => f.key); // ["score"]
 */
export function extractSchema(mod: Readonly<Record<string, unknown>>, options: ExtractOptions = {}): ComponentSchema[] {
  return extractModule(mod, options).classes.map((c) => c.schema);
}
