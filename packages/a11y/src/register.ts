/**
 * Registering the accessibility components with a component registry, like `registerFx` does for `@griddle/fx`.
 *
 * A shipped game uses `registerA11y` with the schemas of `@griddle/lang`'s `BUILTIN_SCHEMAS` (a test checks they equal what
 * `@field` extraction finds); the editor and tests that use a `ComponentRegistry` can `registerModule(a11yComponents)`.
 */
import { BUILTIN_SCHEMAS, type ComponentSchema } from "@griddle/lang";
import type { RuntimeRegistry } from "@griddle/core";
import { Accessible } from "./accessible";

/** Every component class of this package, by `.grd` type name. */
export const a11yComponents = { Accessible };

/** The `.grd` type names of the accessibility components. */
export const A11Y_COMPONENTS = Object.keys(a11yComponents) as (keyof typeof a11yComponents)[];

/**
 * Registers `Accessible` with its schema from `schemas` (the built-ins by default).
 *
 * @example
 * const registry = new RuntimeRegistry();
 * registerA11y(registry);
 */
export function registerA11y(registry: RuntimeRegistry, schemas: Iterable<ComponentSchema> = BUILTIN_SCHEMAS): void {
  const byType = new Map<string, ComponentSchema>();
  for (const s of schemas) byType.set(s.type, s);
  for (const [name, ctor] of Object.entries(a11yComponents)) {
    const schema = byType.get(name);
    if (schema === undefined) throw new Error(`no schema for a11y component ${name}`);
    registry.register(name, ctor, schema);
  }
}
