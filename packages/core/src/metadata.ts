/**
 * `Symbol.metadata` polyfill and the decorator metadata keys.
 *
 * TC39 standard decorators store their data on `context.metadata`, which is keyed by
 * `Symbol.metadata`. Engines do not ship that symbol yet, so it is defined here. Both
 * TypeScript and esbuild fall back to `Symbol.for("Symbol.metadata")` when the symbol is
 * missing, which is exactly the value used here, so classes compiled either way agree.
 *
 * Import this module before any decorated class is evaluated. `field.ts` does so.
 */

/** The symbol under which a class exposes its decorator metadata object. */
export const metadataKey: symbol = (() => {
  const existing = (Symbol as { metadata?: symbol }).metadata;
  if (typeof existing === "symbol") return existing;
  const sym = Symbol.for("Symbol.metadata");
  Object.defineProperty(Symbol, "metadata", { value: sym, configurable: true, writable: true });
  return sym;
})();

/** Key of the field list on a metadata object. A registered symbol, so duplicate copies of this package agree. */
export const FIELDS_KEY: symbol = Symbol.for("griddle.fields");

/** A class constructor viewed as a holder of decorator metadata. */
type WithMetadata = { [k: symbol]: object | undefined };

/**
 * Returns the decorator metadata object of a class, or `undefined` when the class and its
 * ancestors have no decorated members.
 *
 * @example
 * const meta = getMetadata(PlayerController);
 */
export function getMetadata(ctor: object): object | undefined {
  return (ctor as WithMetadata)[metadataKey];
}

/**
 * Returns the own metadata object of a class, creating it (inheriting from the parent class
 * metadata) when the class has none. Programmatic equivalent of what the runtime does for
 * decorated classes; used to define fields without decorator syntax.
 *
 * @example
 * const meta = ensureMetadata(MyComponent);
 */
export function ensureMetadata(ctor: object): object {
  if (Object.prototype.hasOwnProperty.call(ctor, metadataKey)) return (ctor as WithMetadata)[metadataKey]!;
  const parent = Object.getPrototypeOf(ctor) as WithMetadata | null;
  const meta = Object.create(parent?.[metadataKey] ?? null) as object;
  Object.defineProperty(ctor, metadataKey, { value: meta, configurable: true, writable: true });
  return meta;
}
