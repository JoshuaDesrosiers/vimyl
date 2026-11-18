/**
 * What a timeline can animate, as the editor offers it. The table of properties and the kind of value each key holds comes from
 * the validator (`animatableProps` in `@griddle/lang`), so a track made here is never an error in the file.
 *
 * Tracks address node properties (`ghost.y`, `hp_fill.visible`). The requirements also ask for numeric component fields; the
 * language has no track form for them (`grd-language`: `node.prop` only, and `@griddle/core` compiles node properties only), so
 * they are not offered. See the spec's deviations.
 */
import { animatableProps, printValue, type NodeType, type PropKind, type SceneNode, type Value } from "@griddle/lang";
import type { PropValue } from "@griddle/core";

/** The glyph of a kind of track, next to its name (`design-system.md`: color is never the only signal). */
export function glyphOfKind(kind: PropKind): string {
  switch (kind) {
    case "number":
      return "#";
    case "visible":
      return "?";
    case "str":
      return '"';
    case "char":
      return "*";
    case "sprite":
      return "@";
    case "align":
      return "~";
  }
}

/** The name of a kind of track for assistive technology and tooltips. */
export function nameOfKind(kind: PropKind): string {
  switch (kind) {
    case "number":
      return "number";
    case "visible":
      return "visible (1 or 0)";
    case "str":
      return "text";
    case "char":
      return "palette color";
    case "sprite":
      return "sprite";
    case "align":
      return "alignment";
  }
}

/** The properties of one node type a track can animate, with the kind of value each holds. */
export function propsOfType(nodeType: NodeType): { prop: string; kind: PropKind }[] {
  return animatableProps(nodeType);
}

/** The kind of value `prop` of a node of `nodeType` holds, or `null` when it cannot be animated. */
export function kindOf(nodeType: NodeType, prop: string): PropKind | null {
  return propsOfType(nodeType).find((p) => p.prop === prop)?.kind ?? null;
}

/**
 * The key value for a property value as the scene stores it. `visible` is written as 1 or 0, as the example file does.
 *
 * @example
 * valueOfRaw("visible", true); // { t: "num", v: 1 }
 */
export function valueOfRaw(kind: PropKind, raw: PropValue): Value {
  switch (kind) {
    case "number":
      return { t: "num", v: typeof raw === "number" ? raw : Number(raw) || 0 };
    case "visible":
      return { t: "num", v: raw === true || (typeof raw === "number" && raw !== 0) ? 1 : 0 };
    case "str":
      return { t: "str", v: String(raw) };
    case "char":
    case "sprite":
    case "align":
      return { t: "ident", v: String(raw) };
  }
}

/** True when `v` is a value a key of this kind may hold (what the validator accepts). */
export function fitsKind(kind: PropKind, v: Value): boolean {
  switch (kind) {
    case "number":
      return v.t === "num";
    case "visible":
      return v.t === "num" || v.t === "bool";
    case "str":
      return v.t === "str";
    case "char":
      return v.t === "ident" && v.v.length === 1;
    case "sprite":
      return v.t === "ident";
    case "align":
      return v.t === "ident" && (v.v === "left" || v.v === "center" || v.v === "right");
  }
}

/** A value to show or announce: `-2`, `r`, `"OUCH!"`. */
export function describeValue(v: Value | null): string {
  return v === null ? "no value" : printValue(v);
}

/**
 * The node properties an edit of the document's `props[key]` writes, as timeline properties: `at` is `x` and `y`, `size` is `w`
 * and `h`, and the other keys have the same name. Auto-key uses it to turn a property edit into keys.
 *
 * @example
 * keysFor("at", { t: "vec", x: 4, y: 9 }); // [{ prop: "x", value: 4 }, { prop: "y", value: 9 }]
 */
export function keysFor(key: string, value: Value): { prop: string; value: Value }[] {
  switch (key) {
    case "at":
      return value.t === "vec" ? [{ prop: "x", value: { t: "num", v: value.x } }, { prop: "y", value: { t: "num", v: value.y } }] : [];
    case "size":
      return value.t === "vec" ? [{ prop: "w", value: { t: "num", v: value.x } }, { prop: "h", value: { t: "num", v: value.y } }] : [];
    case "fill":
    case "color":
    case "align":
    case "sprite":
    case "text":
    case "frame":
    case "value":
    case "visible":
    case "opacity":
      return [{ prop: key, value }];
    default:
      return [];
  }
}

/** The value a node holds for a timeline property before any timeline touches it, as its document props say (for `x` and `y`: `at`). */
export function baseValue(node: SceneNode, prop: string): Value | null {
  const at = node.props.at;
  const size = node.props.size;
  switch (prop) {
    case "x":
      return at !== undefined && at.t === "vec" ? { t: "num", v: at.x } : null;
    case "y":
      return at !== undefined && at.t === "vec" ? { t: "num", v: at.y } : null;
    case "w":
      return size !== undefined && size.t === "vec" ? { t: "num", v: size.x } : null;
    case "h":
      return size !== undefined && size.t === "vec" ? { t: "num", v: size.y } : null;
    case "opacity":
      return node.props.opacity ?? { t: "num", v: 1 };
    case "frame":
      return node.props.frame ?? { t: "num", v: 0 };
    default:
      return node.props[prop] ?? null;
  }
}
