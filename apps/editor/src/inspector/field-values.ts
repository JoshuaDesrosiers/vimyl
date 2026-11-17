/**
 * Conversions between serialized `Value`s and what the controls hold, plus the defaults of list items. Pure.
 */
import type { FieldSchema, FieldType, Value } from "@griddle/lang";

/** A number from a value, or `fallback`. */
export function asNumber(v: Value, fallback = 0): number {
  return v.t === "num" ? v.v : fallback;
}

/** Text from a value of any scalar form (an ident or a string), or `""`. */
export function asText(v: Value): string {
  return v.t === "str" || v.t === "ident" ? v.v : v.t === "num" ? String(v.v) : "";
}

/** A `vec` from a value, or the zero vector. */
export function asVec(v: Value): { x: number; y: number } {
  return v.t === "vec" ? { x: v.x, y: v.y } : { x: 0, y: 0 };
}

/** The items of a list value. */
export function asItems(v: Value): readonly Value[] {
  return v.t === "list" ? v.items : [];
}

/** Whether values of this field type are written as a bare identifier (a name or a palette character) rather than a string. */
export function isIdentType(type: FieldType): boolean {
  return type === "enum" || type === "color" || type === "node" || type === "prefab" || type === "data";
}

/** Wraps text as the value of a field of `type`: identifiers for names and characters, strings for text and assets. */
export function textValue(type: FieldType, text: string): Value {
  return isIdentType(type) ? { t: "ident", v: text } : { t: "str", v: text };
}

/** The value a new list item of `of` starts with. */
export function itemDefault(of: FieldType | undefined): Value {
  switch (of) {
    case "number":
    case "int":
      return { t: "num", v: 0 };
    case "bool":
      return { t: "bool", v: false };
    case "vec2":
      return { t: "vec", x: 0, y: 0 };
    case "enum":
    case "color":
    case "node":
    case "prefab":
    case "data":
      return { t: "ident", v: "" };
    default:
      return { t: "str", v: "" };
  }
}

/** The schema of the items of a list field, for rendering each item with the control of its type. */
export function itemSchemaOf(fs: FieldSchema, index: number): FieldSchema {
  const of = fs.of ?? "text";
  const out: FieldSchema = { key: `${fs.key}[${index}]`, type: of, default: itemDefault(of) };
  if (fs.min !== undefined) out.min = fs.min;
  if (fs.max !== undefined) out.max = fs.max;
  if (fs.step !== undefined) out.step = fs.step;
  if (fs.options !== undefined) out.options = fs.options;
  return out;
}

/** The list with item `i` replaced. */
export function withItem(list: Value, i: number, item: Value): Value {
  const items = asItems(list).slice();
  items[i] = item;
  return { t: "list", items };
}

/** The list with `item` added at the end. */
export function withAppended(list: Value, item: Value): Value {
  return { t: "list", items: [...asItems(list), item] };
}

/** The list without item `i`. */
export function withoutItem(list: Value, i: number): Value {
  const items = asItems(list).slice();
  items.splice(i, 1);
  return { t: "list", items };
}

/**
 * The increment of a number field: its own `step`, whole numbers for `int`, hundredths for a small range
 * (span 10 or less) or a fractional default, whole numbers otherwise.
 */
export function stepOf(fs: FieldSchema): number {
  if (fs.step !== undefined) return fs.step;
  if (fs.type === "int") return 1;
  if (fs.min !== undefined && fs.max !== undefined && fs.max - fs.min <= 10) return 0.01;
  if (fs.default.t === "num" && !Number.isInteger(fs.default.v)) return 0.01;
  return 1;
}