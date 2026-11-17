/**
 * Conversion between serialized `Value`s and the live values on component instances.
 *
 * Live values by field type:
 * `number`, `int` -> number; `bool` -> boolean; `text`, `enum`, `color` -> string;
 * `vec2` -> `{ x, y }`; `list` -> array of live items;
 * `node` -> `SceneNode | null`; `prefab` -> `Prefab | null`; `data` -> the view model's data object or `null`;
 * `asset` -> whatever the scene's asset resolver returns (`{ path }` by default) or `null`.
 *
 * Right after deserialization a reference field holds the *name* (a string). The scene
 * swaps the name for the object when the component awakes (`refs.ts`).
 */
import type { FieldSchema, FieldType, Value } from "@griddle/lang";
import { SceneNode } from "./node";
import type { Vec2 } from "./types";
import { VM_KEY, type ViewModelInstance } from "./viewmodel";

/** Field types whose live value is an object resolved from a name. */
export function isRefType(t: FieldType): boolean {
  return t === "node" || t === "prefab" || t === "data" || t === "asset";
}

const itemSchemas = new WeakMap<FieldSchema, FieldSchema>();

/** The schema of the items of a `list` field. */
export function itemSchema(fs: FieldSchema): FieldSchema {
  let item = itemSchemas.get(fs);
  if (item === undefined) {
    const type: FieldType = fs.of ?? "number";
    item = { key: fs.key, type, default: { t: "num", v: 0 } };
    if (fs.min !== undefined) item.min = fs.min;
    if (fs.max !== undefined) item.max = fs.max;
    if (fs.options !== undefined) item.options = fs.options;
    itemSchemas.set(fs, item);
  }
  return item;
}

function isVec(x: unknown): x is Vec2 {
  return typeof x === "object" && x !== null && typeof (x as Vec2).x === "number" && typeof (x as Vec2).y === "number";
}

/**
 * Converts a serialized value to the live value of a field. A `vec2` or list in `current` is
 * reused and updated in place, so resetting a pooled component allocates nothing.
 *
 * @example
 * liveFromValue({ t: "num", v: 48 }, speedSchema, undefined); // 48
 */
export function liveFromValue(v: Value, fs: FieldSchema, current: unknown): unknown {
  switch (fs.type) {
    case "number":
    case "int":
      return v.t === "num" ? v.v : 0;
    case "bool":
      return v.t === "bool" ? v.v : false;
    case "text":
    case "asset":
      return v.t === "str" || v.t === "ident" ? v.v : "";
    case "enum":
    case "color":
    case "node":
    case "prefab":
    case "data":
      return v.t === "ident" || v.t === "str" ? v.v : v.t === "num" ? String(v.v) : "";
    case "vec2": {
      const out = isVec(current) ? current : { x: 0, y: 0 };
      if (v.t === "vec") {
        out.x = v.x;
        out.y = v.y;
      }
      return out;
    }
    case "list": {
      const out = Array.isArray(current) ? (current as unknown[]) : [];
      out.length = 0;
      if (v.t === "list") {
        const item = itemSchema(fs);
        for (let i = 0; i < v.items.length; i++) out.push(liveFromValue(v.items[i]!, item, undefined));
      }
      return out;
    }
  }
}

/** Name of the object a reference field holds, or `null` if it is not a known reference object. */
export function refName(live: unknown): string | null {
  if (live instanceof SceneNode) return live.id;
  if (typeof live === "object" && live !== null) {
    const p = live as { name?: unknown; spawn?: unknown };
    if (typeof p.spawn === "function" && typeof p.name === "string") return p.name;
    const vm = (live as { [VM_KEY]?: ViewModelInstance })[VM_KEY];
    if (vm !== undefined) return vm.name;
    const path = (live as { path?: unknown }).path;
    if (typeof path === "string") return path;
  }
  return null;
}

/**
 * Converts the live value of a field back to a serialized value. Returns `null` when the live
 * value cannot be written (NaN, an unresolved reference with no remembered name).
 *
 * @example
 * valueFromLive(48, speedSchema, undefined); // { t: "num", v: 48 }
 */
export function valueFromLive(live: unknown, fs: FieldSchema, unresolvedName: string | undefined): Value | null {
  switch (fs.type) {
    case "number":
    case "int":
      return typeof live === "number" && Number.isFinite(live) ? { t: "num", v: live } : null;
    case "bool":
      return typeof live === "boolean" ? { t: "bool", v: live } : null;
    case "text":
      return typeof live === "string" ? { t: "str", v: live } : null;
    case "enum":
    case "color":
      return typeof live === "string" && live !== "" ? { t: "ident", v: live } : null;
    case "vec2":
      return isVec(live) && Number.isFinite(live.x) && Number.isFinite(live.y) ? { t: "vec", x: live.x, y: live.y } : null;
    case "list": {
      if (!Array.isArray(live)) return null;
      const item = itemSchema(fs);
      const items: Value[] = [];
      for (const x of live as unknown[]) {
        const iv = valueFromLive(x, item, undefined);
        if (iv === null) return null;
        items.push(iv);
      }
      return { t: "list", items };
    }
    case "asset": {
      const name = typeof live === "string" ? live : refName(live) ?? unresolvedName ?? null;
      return name === null ? null : { t: "str", v: name };
    }
    default: {
      // node, prefab, data
      const name = typeof live === "string" ? live : refName(live) ?? unresolvedName ?? null;
      return name === null || name === "" ? null : { t: "ident", v: name };
    }
  }
}
