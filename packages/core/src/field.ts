/**
 * The `@field` decorator.
 *
 * `@field` marks a class property as serializable and inspectable. It uses TC39 standard
 * decorators and stores one `FieldMeta` per field on `context.metadata`. Nothing runs at
 * decoration time except that registration; the type and default come later from
 * {@link extractSchemas}, which reads the class's initializers.
 */
import type { FieldType } from "@griddle/lang";
import { FIELDS_KEY, ensureMetadata, getMetadata, metadataKey } from "./metadata";

/**
 * Options of `@field`.
 *
 * `type` is inferred from the initializer (number, bool, text, vec2, list) when omitted.
 * `default` names the default target of a reference field (`node`, `prefab`, `data`, `asset`).
 */
export interface FieldOptions {
  type?: FieldType;
  min?: number;
  max?: number;
  step?: number;
  options?: readonly string[];
  tooltip?: string;
  /** Item type of a `list` field. Inferred from the first item of the initializer when omitted. */
  of?: FieldType;
  /** Default reference name for `node`, `prefab`, `data` and `asset` fields. */
  default?: string;
}

/** One declared field. `problem` is set when the decorator was used somewhere it cannot work. */
export interface FieldMeta {
  readonly key: string;
  readonly opts: Readonly<FieldOptions>;
  readonly problem?: string;
}

type FieldList = FieldMeta[];
type FieldHolder = { [k: symbol]: FieldList | undefined };

/**
 * Adds (or replaces, by key) a field on a metadata object. A subclass gets its own copy of
 * the inherited list, so it never mutates its parent's fields.
 *
 * @example
 * addFieldMeta(ensureMetadata(MyClass), { key: "speed", opts: { min: 0 } });
 */
export function addFieldMeta(meta: object, fm: FieldMeta): void {
  const holder = meta as FieldHolder;
  if (!Object.prototype.hasOwnProperty.call(meta, FIELDS_KEY)) {
    Object.defineProperty(meta, FIELDS_KEY, { value: [...(holder[FIELDS_KEY] ?? [])], configurable: true, writable: true });
  }
  const list = holder[FIELDS_KEY]!;
  const at = list.findIndex((f) => f.key === fm.key);
  if (at >= 0) list[at] = fm;
  else list.push(fm);
}

/**
 * Programmatic form of `@field`, for components that are generated or declared without
 * decorator syntax.
 *
 * @example
 * defineField(Wobble, "amount", { min: 0, max: 8 });
 */
export function defineField(ctor: object, key: string, opts: FieldOptions = {}): void {
  addFieldMeta(ensureMetadata(ctor), { key, opts });
}

/**
 * Declares several fields at once, in the order of the table's keys: `defineField` for each entry. Built-in
 * components use it in a `static {}` block instead of the decorator (the decorator helpers are not shipped,
 * and a class that a bundle drops takes its metadata with it).
 *
 * @example
 * class Spin extends Component { speed = 1; static { fields(this, { speed: { min: 0 } }); } }
 */
export function fields(ctor: object, table: Readonly<Record<string, FieldOptions>>): void {
  for (const key in table) defineField(ctor, key, table[key]);
}

/**
 * Returns the fields declared on a class and its ancestors, parents first.
 *
 * @example
 * getFieldMetas(PlayerController).map((f) => f.key); // ["speed", "jumpVelocity", ...]
 */
export function getFieldMetas(ctor: object): readonly FieldMeta[] {
  const meta = getMetadata(ctor) as FieldHolder | undefined;
  return meta?.[FIELDS_KEY] ?? [];
}

/**
 * Marks a class property as a serialized, inspector-editable field.
 *
 * @example
 * class Mover extends Component {
 *   @field({ min: 0, max: 200 }) speed = 48;
 *   @field() loop = true;
 *   @field({ type: "prefab" }) bullet!: Prefab;
 * }
 */
export function field(opts: FieldOptions = {}): (value: undefined, context: ClassFieldDecoratorContext) => void {
  return (_value, context) => {
    const meta = context.metadata as object | undefined;
    if (meta === undefined) {
      throw new TypeError(`@field needs decorator metadata (Symbol.metadata, key ${String(metadataKey)}); the toolchain did not provide it`);
    }
    const key = String(context.name);
    let problem: string | undefined;
    if (context.static) problem = `@field \`${key}\` is static; fields must be instance properties`;
    else if (context.private) problem = `@field \`${key}\` is private (#); fields must be public so the inspector can reach them`;
    else if (typeof context.name !== "string") problem = `@field \`${key}\` has a symbol name; fields need a string name`;
    addFieldMeta(meta, problem === undefined ? { key, opts } : { key, opts, problem });
  };
}
