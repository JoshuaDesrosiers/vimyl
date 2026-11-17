/**
 * The logic of the Data panel as pure functions: typed values, new properties, validation and the operations that
 * edit, rename and delete view model properties (renames are reference-aware, see `model/refs.ts`).
 */
import { ZERO_SPAN, type FileNode, type Value, type ViewModelNode, type ViewModelPropNode, type ViewModelPropType } from "@griddle/lang";
import type { Op } from "../model/ops";
import { viewModelPropUsages } from "../model/refs";
import { findViewModel, uniqueName, takenNames } from "../model/tree";

/** The property types in the order of the add menu. */
export const PROP_TYPES: readonly ViewModelPropType[] = ["number", "text", "bool", "trigger"];

/** The color class of a type name (text label always shown next to it). */
export function typeClass(type: ViewModelPropType): string {
  return `t-${type}`;
}

/** The value a new property of `type` starts with (`null` for a trigger, which has none). */
export function defaultFor(type: ViewModelPropType): Value | null {
  switch (type) {
    case "number":
      return { t: "num", v: 0 };
    case "text":
      return { t: "str", v: "" };
    case "bool":
      return { t: "bool", v: false };
    case "trigger":
      return null;
  }
}

/** The step of a number control: whole numbers for a whole-number range, hundredths otherwise. */
export function stepFor(prop: Pick<ViewModelPropNode, "default" | "range">): number {
  const whole = (n: number): boolean => Number.isInteger(n);
  if (prop.range !== null && whole(prop.range.min) && whole(prop.range.max) && (prop.default === null || prop.default.t !== "num" || whole(prop.default.v))) return 1;
  if (prop.range === null && prop.default !== null && prop.default.t === "num" && whole(prop.default.v)) return 1;
  return 0.01;
}

/** The current value of a property as a plain JS value (its default, or the type's zero). */
export function plain(prop: ViewModelPropNode): number | string | boolean | null {
  const d = prop.default;
  if (prop.type === "trigger") return null;
  if (d === null) return prop.type === "number" ? 0 : prop.type === "text" ? "" : false;
  return d.t === "num" || d.t === "str" || d.t === "bool" ? d.v : null;
}

/** Clamps `v` to `range` (when there is one). */
export function clampTo(v: number, range: ViewModelPropNode["range"]): number {
  return range === null ? v : Math.min(range.max, Math.max(range.min, v));
}

/**
 * Turns what a control produced into a `Value` for the property, or `null` when it is not valid (a number field that is
 * empty or not a number). Numbers are clamped to the range.
 *
 * @example
 * parseValue({ type: "number", range: { min: 0, max: 100 } }, "250"); // { t: "num", v: 100 }
 */
export function parseValue(prop: Pick<ViewModelPropNode, "type" | "range">, raw: string | number | boolean): Value | null {
  switch (prop.type) {
    case "number": {
      const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
      return Number.isFinite(n) ? { t: "num", v: clampTo(n, prop.range) } : null;
    }
    case "text":
      return { t: "str", v: String(raw) };
    case "bool":
      return { t: "bool", v: raw === true || raw === "true" };
    case "trigger":
      return null;
  }
}

/** Why `name` cannot be a property name of `vm`, or `null`. `current` is the property being renamed. */
export function validatePropName(vm: ViewModelNode, name: string, current?: string): string | null {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return "use letters, digits and underscores, not starting with a digit";
  if (name !== current && vm.props.some((p) => p.name === name)) return `\`${name}\` is already a property of ${vm.name}`;
  return null;
}

/** Why `name` cannot be the name of a new view model, or `null`. */
export function validateViewModelName(file: FileNode, name: string): string | null {
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(name)) return "use PascalCase: start with a capital letter";
  if (takenNames(file).has(name)) return `\`${name}\` is already used`;
  return null;
}

/** The operation that adds a property of `type` at the end of a view model. Returns the new property's name too. */
export function planAddProp(file: FileNode, vmName: string, type: ViewModelPropType): { op: Op; name: string } | null {
  const vm = findViewModel(file, vmName);
  if (vm === null) return null;
  const name = uniqueName(type === "trigger" ? "fire" : "value", new Set(vm.decl.props.map((p) => p.name)));
  const prop: ViewModelPropNode = { kind: "viewmodel-prop", name, type, default: defaultFor(type), range: null, span: ZERO_SPAN, comments: [] };
  return { op: { t: "insertVmProp", vm: vmName, index: vm.decl.props.length, prop }, name };
}

/** The operation that adds a new, empty view model after the last one (or before the first artboard). */
export function planAddViewModel(file: FileNode, name: string): Op {
  let at = -1;
  file.decls.forEach((d, i) => {
    if (d.kind === "viewmodel") at = i + 1;
  });
  if (at < 0) {
    at = file.decls.findIndex((d) => d.kind === "script" || d.kind === "artboard" || d.kind === "prefab");
    if (at < 0) at = file.decls.length;
  }
  return { t: "insertDecl", index: at, decl: { kind: "viewmodel", name, props: [], span: ZERO_SPAN, comments: [], trailingComments: [] } };
}

/** The operation that sets the stored (default) value of a property. `null` when the value is not valid or unchanged. */
export function planSetValue(file: FileNode, vmName: string, propName: string, raw: string | number | boolean): Op | null {
  const vm = findViewModel(file, vmName);
  const index = vm === null ? -1 : vm.decl.props.findIndex((p) => p.name === propName);
  if (vm === null || index < 0) return null;
  const prop = vm.decl.props[index]!;
  const value = parseValue(prop, raw);
  if (value === null) return null;
  return { t: "replaceVmProp", vm: vmName, index, prop: { ...prop, default: value } };
}

/** The operation that sets or clears the range of a number property. */
export function planSetRange(file: FileNode, vmName: string, propName: string, range: { min: number; max: number } | null): Op | null {
  const vm = findViewModel(file, vmName);
  const index = vm === null ? -1 : vm.decl.props.findIndex((p) => p.name === propName);
  if (vm === null || index < 0 || vm.decl.props[index]!.type !== "number") return null;
  if (range !== null && !(range.min < range.max)) return null;
  const prop = vm.decl.props[index]!;
  const d = prop.default !== null && prop.default.t === "num" ? prop.default.v : 0;
  return { t: "replaceVmProp", vm: vmName, index, prop: { ...prop, range, default: { t: "num", v: clampTo(d, range) } } };
}

/** The operation that deletes a property, and how many places still mention it (they become unknown paths). */
export function planDeleteProp(file: FileNode, vmName: string, propName: string): { op: Op; usages: number } | null {
  const vm = findViewModel(file, vmName);
  const index = vm === null ? -1 : vm.decl.props.findIndex((p) => p.name === propName);
  if (vm === null || index < 0) return null;
  return { op: { t: "removeVmProp", vm: vmName, index }, usages: viewModelPropUsages(file, vmName, propName) };
}

/** The operation that renames a property everywhere it is used. `null` when the name is invalid or unchanged. */
export function planRenameProp(file: FileNode, vmName: string, from: string, to: string): Op | null {
  const vm = findViewModel(file, vmName);
  if (vm === null || from === to || validatePropName(vm.decl, to, from) !== null) return null;
  return { t: "renameVmProp", vm: vmName, from, to };
}

/** The `ViewModel.prop` path a property is known by at run time. */
export function pathOf(vm: string, prop: string): string {
  return `${vm}.${prop}`;
}
