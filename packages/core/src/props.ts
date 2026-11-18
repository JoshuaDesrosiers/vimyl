/**
 * Node property accessors by name.
 *
 * Timelines and bindings address node properties by the names `.grd` uses
 * (`x`, `y`, `visible`, `w`, `h`, `fill`, `frame`, `sprite`, `text`, `color`, `align`, `value`).
 * Each accessor is a pair of plain functions resolved once at load, so per-frame writes
 * need no lookups by string and allocate nothing.
 */
import type { Value } from "@griddle/lang";
import type { SceneNode } from "./node";

/** A property value as the nodes store it. */
export type PropValue = number | string | boolean;

/** Reads and writes one node property. */
export interface PropAccessor {
  readonly name: string;
  get(node: SceneNode): PropValue;
  set(node: SceneNode, v: PropValue): void;
}

function asNumber(v: PropValue): number {
  return typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : Number(v);
}
function asBool(v: PropValue): boolean {
  return typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : v !== "" && v !== "0" && v !== "false";
}
function asChar(v: PropValue): string {
  return typeof v === "string" ? v : String(v);
}

const ACCESSORS: Readonly<Record<string, PropAccessor>> = {
  x: { name: "x", get: (n) => n.x, set: (n, v) => void (n.x = asNumber(v)) },
  y: { name: "y", get: (n) => n.y, set: (n, v) => void (n.y = asNumber(v)) },
  w: { name: "w", get: (n) => n.width, set: (n, v) => void (n.width = asNumber(v)) },
  h: { name: "h", get: (n) => n.height, set: (n, v) => void (n.height = asNumber(v)) },
  frame: { name: "frame", get: (n) => n.frame, set: (n, v) => void (n.frame = asNumber(v)) },
  value: { name: "value", get: (n) => n.value, set: (n, v) => void (n.value = asNumber(v)) },
  opacity: { name: "opacity", get: (n) => n.opacity, set: (n, v) => void (n.opacity = asNumber(v)) },
  visible: { name: "visible", get: (n) => n.visible, set: (n, v) => void (n.visible = asBool(v)) },
  sprite: { name: "sprite", get: (n) => n.sprite, set: (n, v) => void (n.sprite = asChar(v)) },
  text: { name: "text", get: (n) => n.text, set: (n, v) => void (n.text = asChar(v)) },
  fill: { name: "fill", get: (n) => n.fill, set: (n, v) => void (n.fill = asChar(v)) },
  color: { name: "color", get: (n) => n.color, set: (n, v) => void (n.color = asChar(v)) },
  align: { name: "align", get: (n) => n.align, set: (n, v) => void (n.align = asChar(v)) },
};

/**
 * Returns the accessor for a property name, or `null` when the name is not animatable.
 *
 * @example
 * propAccessor("visible")?.set(node, 0);
 */
export function propAccessor(name: string): PropAccessor | null {
  return Object.prototype.hasOwnProperty.call(ACCESSORS, name) ? ACCESSORS[name]! : null;
}

/**
 * Converts a literal to the raw value nodes store, or `null` for vectors and lists.
 *
 * @example
 * rawOf({ t: "ident", v: "r" }); // "r"
 */
export function rawOf(v: Value): PropValue | null {
  switch (v.t) {
    case "num":
    case "bool":
    case "ident":
    case "str":
      return v.v;
    default:
      return null;
  }
}
