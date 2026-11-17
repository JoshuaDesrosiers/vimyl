/**
 * View models: typed, observable data that scripts write and bindings read.
 *
 * Each property has a version counter that increases only when the value really changes.
 * Bindings remember the versions they last saw, so they recompute only when a source
 * changed. A `trigger` property is a function on the data object: calling it marks the
 * trigger as fired until the next machine step.
 */
import type { Value, ViewModelNode, ViewModelPropNode } from "@griddle/lang";

/** Raw value of a view model property. Triggers hold `false`. */
export type VmValue = number | string | boolean;

/** Hidden key on a data object that leads back to its view model. */
export const VM_KEY: unique symbol = Symbol.for("griddle.viewmodel");

function defaultOf(p: ViewModelPropNode): VmValue {
  const v: Value | null = p.default;
  if (v !== null) {
    if (v.t === "num" || v.t === "str" || v.t === "bool") return v.v;
  }
  switch (p.type) {
    case "number":
      return 0;
    case "text":
      return "";
    default:
      return false;
  }
}

/**
 * A running view model.
 *
 * @example
 * const vm = new ViewModelInstance(parse(src).file.decls[0] as ViewModelNode);
 * vm.data.hp -= 10;
 * vm.get("hp"); // 62
 */
export class ViewModelInstance {
  readonly name: string;
  readonly props: readonly ViewModelPropNode[];
  /** Current values by property index. */
  readonly values: VmValue[];
  /** Change counter per property. */
  readonly versions: Uint32Array;
  /** 1 while a trigger property is fired. */
  readonly fired: Uint8Array;
  /** The object scripts see (`DataRef`). */
  readonly data: Record<string, unknown>;
  private readonly index = new Map<string, number>();
  private readonly triggers: number[] = [];
  /** Bumps on any property change. */
  version = 0;
  private anyFired = false;

  constructor(decl: ViewModelNode) {
    this.name = decl.name;
    this.props = decl.props;
    const n = decl.props.length;
    this.values = new Array<VmValue>(n);
    this.versions = new Uint32Array(n);
    this.fired = new Uint8Array(n);
    this.data = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(this.data, VM_KEY, { value: this });
    for (let i = 0; i < n; i++) {
      const p = decl.props[i]!;
      this.index.set(p.name, i);
      this.values[i] = defaultOf(p);
      if (p.type === "trigger") {
        this.triggers.push(i);
        Object.defineProperty(this.data, p.name, { value: () => this.fire(i), enumerable: true });
      } else {
        Object.defineProperty(this.data, p.name, {
          get: () => this.values[i],
          set: (v: unknown) => this.setAt(i, v),
          enumerable: true,
        });
      }
    }
  }

  /** Index of a property, or -1. */
  indexOf(prop: string): number {
    return this.index.get(prop) ?? -1;
  }

  /**
   * Reads a property by name. Triggers read as `false`.
   *
   * @example
   * vm.get("score");
   */
  get(prop: string): VmValue | undefined {
    const i = this.index.get(prop);
    return i === undefined ? undefined : this.values[i];
  }

  /**
   * Writes a property by name. Numbers are clamped to the declared `range`; a value of the
   * wrong type is converted (`Number`, `String`, `Boolean`); NaN is ignored. Returns false for unknown names.
   *
   * @example
   * vm.set("hp", 150); // stored as 100 when the range is 0..100
   */
  set(prop: string, value: unknown): boolean {
    const i = this.index.get(prop);
    if (i === undefined) return false;
    if (this.props[i]!.type === "trigger") {
      if (value) this.fire(i);
      return true;
    }
    this.setAt(i, value);
    return true;
  }

  /** Writes by index. */
  setAt(i: number, value: unknown): void {
    const p = this.props[i]!;
    let next: VmValue;
    switch (p.type) {
      case "number": {
        let n = typeof value === "number" ? value : Number(value);
        if (Number.isNaN(n)) return;
        if (p.range !== null) n = n < p.range.min ? p.range.min : n > p.range.max ? p.range.max : n;
        next = n;
        break;
      }
      case "text":
        next = typeof value === "string" ? value : String(value);
        break;
      case "bool":
        next = Boolean(value);
        break;
      default:
        return;
    }
    if (this.values[i] === next) return;
    this.values[i] = next;
    this.versions[i]!++;
    this.version++;
  }

  /** Fires the trigger at index `i`. */
  fire(i: number): void {
    this.fired[i] = 1;
    this.anyFired = true;
    this.versions[i]!++;
    this.version++;
  }

  /** Clears every fired trigger. The scene calls it after the state machines ran. */
  clearTriggers(): void {
    if (!this.anyFired) return;
    for (let k = 0; k < this.triggers.length; k++) this.fired[this.triggers[k]!] = 0;
    this.anyFired = false;
  }
}
