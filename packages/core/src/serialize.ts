/**
 * Component serialization.
 *
 * `serializeComponent` writes only the fields that differ from the schema defaults, then the
 * unknown fields the file had (`__extra`), so nothing is lost when a script is renamed or
 * rolled back. `deserializeComponent` fills defaults, coerces each value to its field type,
 * and reports what it had to change as diagnostics instead of failing.
 *
 * The printer in `@griddle/lang` does its own default elision, so writing the AST out with
 * or without a schema registry gives the same text for these nodes.
 */
import type { ComponentFieldNode, ComponentNode, ComponentSchema, FieldSchema, Value } from "@griddle/lang";
import { ZERO_SPAN, valuesEqual } from "@griddle/lang";
import type { Component, ExtraField } from "./component";
import type { CoreDiagnostic } from "./types";
import { itemSchema, valueFromLive } from "./values";

/** The result of reading a component block. */
export interface DeserializedComponent {
  /** One value per schema field, in schema order. Defaults fill what the block did not write. */
  values: Value[];
  /** Fields the schema does not declare, kept for writing back. */
  extra: ExtraField[];
  enabled: boolean;
}

/** Result of coercing one value: the value, or why it cannot be used. */
export type Coerced = { ok: true; value: Value; note?: string } | { ok: false; reason: string };

function clampNote(fs: FieldSchema, n: number): { n: number; note?: string } {
  if (fs.min !== undefined && n < fs.min) return { n: fs.min, note: `${n} is below the minimum ${fs.min}; using ${fs.min}` };
  if (fs.max !== undefined && n > fs.max) return { n: fs.max, note: `${n} is above the maximum ${fs.max}; using ${fs.max}` };
  return { n };
}

/**
 * Coerces a written value to a field's type.
 *
 * @example
 * coerceValue({ t: "num", v: 3.6 }, intField); // { ok: true, value: { t: "num", v: 4 }, note: "..." }
 */
export function coerceValue(v: Value, fs: FieldSchema): Coerced {
  switch (fs.type) {
    case "number":
    case "int": {
      if (v.t !== "num" || !Number.isFinite(v.v)) return { ok: false, reason: `expected ${fs.type === "int" ? "a whole number" : "a number"}` };
      let n = v.v;
      let note: string | undefined;
      if (fs.type === "int" && !Number.isInteger(n)) {
        n = Math.round(n);
        note = `${v.v} is not a whole number; using ${n}`;
      }
      const c = clampNote(fs, n);
      if (c.note !== undefined) note = c.note;
      // Keep the written value when nothing changed, so -0 survives.
      return note === undefined ? { ok: true, value: v } : { ok: true, value: { t: "num", v: c.n }, note };
    }
    case "bool":
      return v.t === "bool" ? { ok: true, value: v } : { ok: false, reason: "expected true or false" };
    case "text":
    case "asset":
      return v.t === "str" ? { ok: true, value: v } : { ok: false, reason: "expected a quoted string" };
    case "enum":
      if (v.t !== "ident") return { ok: false, reason: "expected a name" };
      if (fs.options !== undefined && !fs.options.includes(v.v)) return { ok: false, reason: `expected one of ${fs.options.join(", ")}` };
      return { ok: true, value: v };
    case "color": {
      if (v.t === "ident" && v.v.length === 1) return { ok: true, value: v };
      if (v.t === "num" && Number.isInteger(v.v) && v.v >= 0 && v.v <= 9) return { ok: true, value: { t: "ident", v: String(v.v) } };
      return { ok: false, reason: "expected one palette char" };
    }
    case "node":
    case "prefab":
    case "data":
      return v.t === "ident" ? { ok: true, value: v } : { ok: false, reason: "expected a name" };
    case "vec2":
      return v.t === "vec" ? { ok: true, value: v } : { ok: false, reason: "expected a vector like 4,8" };
    case "list": {
      if (v.t !== "list") return { ok: false, reason: "expected a list like [1, 2]" };
      const item = itemSchema(fs);
      const items: Value[] = [];
      let note: string | undefined;
      for (const x of v.items) {
        const r = coerceValue(x, item);
        if (!r.ok) return { ok: false, reason: `list item: ${r.reason}` };
        if (r.note !== undefined) note = r.note;
        items.push(r.value);
      }
      return note === undefined && items.every((it, i) => it === v.items[i]) ? { ok: true, value: v } : { ok: true, value: { t: "list", items }, ...(note !== undefined ? { note } : {}) };
    }
  }
}

/**
 * Reads a component block against its schema.
 *
 * @example
 * const { values, extra } = deserializeComponent(schema, block, diagnostics);
 */
export function deserializeComponent(
  schema: ComponentSchema,
  block: Pick<ComponentNode, "type" | "disabled" | "fields">,
  diagnostics: CoreDiagnostic[],
): DeserializedComponent {
  const byKey = new Map<string, number>();
  schema.fields.forEach((f, i) => byKey.set(f.key, i));
  const values: Value[] = schema.fields.map((f) => f.default);
  const seen = new Set<string>();
  const extra: ExtraField[] = [];
  for (const f of block.fields) {
    const at = byKey.get(f.key);
    if (at === undefined) {
      extra.push({ key: f.key, value: f.value });
      diagnostics.push({
        severity: "warning",
        code: "core/unknown-field",
        message: `\`${block.type}\` has no field \`${f.key}\`; it is kept as written`,
        span: f.span,
        component: block.type,
      });
      continue;
    }
    if (seen.has(f.key)) continue;
    seen.add(f.key);
    const fs = schema.fields[at]!;
    const r = coerceValue(f.value, fs);
    if (r.ok) {
      values[at] = r.value;
      if (r.note !== undefined) {
        diagnostics.push({ severity: "warning", code: "core/field-coerce", message: `\`${block.type}.${f.key}\`: ${r.note}`, span: f.valueSpan, component: block.type });
      }
    } else {
      diagnostics.push({
        severity: "warning",
        code: "core/field-coerce",
        message: `\`${block.type}.${f.key}\`: ${r.reason}; using the default`,
        span: f.valueSpan,
        component: block.type,
      });
    }
  }
  return { values, extra, enabled: !block.disabled };
}

/**
 * Writes a live component as a `.grd` component block: non-default fields in schema order,
 * then the unknown fields it carries. A field whose live value cannot be written (NaN, a
 * reference that was never assigned) is left out, which reads back as the default.
 *
 * @example
 * const block = serializeComponent(node.get(PlayerController)!);
 * print({ ...file, decls: [...] }, registry);
 */
export function serializeComponent(c: Component): ComponentNode {
  const schema = c.__info.schema;
  const rec = c as unknown as Record<string, unknown>;
  const fields: ComponentFieldNode[] = [];
  for (const fs of schema.fields) {
    const v = valueFromLive(rec[fs.key], fs, c.__unresolved?.[fs.key]);
    if (v === null || valuesEqual(v, fs.default)) continue;
    fields.push({ kind: "field", key: fs.key, value: v, span: ZERO_SPAN, valueSpan: ZERO_SPAN, comments: [] });
  }
  for (const e of c.__extra) {
    fields.push({ kind: "field", key: e.key, value: e.value, span: ZERO_SPAN, valueSpan: ZERO_SPAN, comments: [] });
  }
  return {
    kind: "component",
    type: c.__info.name,
    disabled: !c.__enabled,
    fields,
    span: ZERO_SPAN,
    comments: [],
    trailingComments: [],
  };
}
