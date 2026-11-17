/**
 * The lean component registry: type name to class, hook mask and schema.
 *
 * This is what a shipped game uses. Its schemas are written by the exporter, so it never
 * reads `@field` metadata and does not pull the extraction code into the bundle. The editor,
 * tests and tools use `ComponentRegistry` (registry.ts), which adds extraction.
 *
 * The hook bitmask is computed once per class here, which is what lets the dispatcher skip
 * components that do not override a hook. Names are module export names, so they survive minification.
 */
import { createRegistry, type ComponentSchema } from "@griddle/lang";
import { computeMask, type ClassInfo, type ComponentClass } from "./component";

/**
 * Registry of component classes with ready-made schemas.
 *
 * @example
 * const registry = new RuntimeRegistry();
 * registry.register("Spawner", Spawner, spawnerSchema);
 */
export class RuntimeRegistry {
  protected readonly byName = new Map<string, ClassInfo>();
  protected readonly byCtor = new Map<ComponentClass, ClassInfo>();
  protected anonymous = 0;

  /** Looks up a class by its `.grd` type name. */
  get(name: string): ClassInfo | undefined {
    return this.byName.get(name);
  }

  /** All registered classes. */
  all(): ClassInfo[] {
    return [...this.byName.values()];
  }

  /**
   * Registers a class under a type name with its schema. Replaces any class registered under that name.
   *
   * @example
   * registry.register("Spin", Spin, schema);
   */
  register(name: string, ctor: ComponentClass, schema: ComponentSchema): ClassInfo {
    const previous = this.byName.get(name);
    if (previous !== undefined && this.byCtor.get(previous.ctor) === previous) this.byCtor.delete(previous.ctor);
    const info: ClassInfo = {
      name,
      ctor,
      mask: computeMask(ctor),
      unique: (ctor as unknown as { unique?: boolean }).unique === true,
      schema,
    };
    this.byName.set(name, info);
    this.byCtor.set(ctor, info);
    return info;
  }

  /** The schema of a class that was never registered. This registry knows no fields; `ComponentRegistry` reads them from `@field`s. */
  protected describe(name: string, _ctor: ComponentClass): ComponentSchema {
    return { type: name, category: "Scripts", fields: [], source: { script: "" } };
  }

  /**
   * The info of a class. A class that was never registered is registered under its own name
   * (made unique if taken), so `node.addComponent(Type)` works without a registration step.
   */
  infoOf(ctor: ComponentClass): ClassInfo {
    const known = this.byCtor.get(ctor);
    if (known !== undefined) return known;
    let name = (ctor as { name?: string }).name || `Component${++this.anonymous}`;
    while (this.byName.has(name)) name = `${name}_${++this.anonymous}`;
    return this.register(name, ctor, this.describe(name, ctor));
  }

  /** The registered name of a class, or `undefined`. */
  nameOf(ctor: ComponentClass): string | undefined {
    return this.byCtor.get(ctor)?.name;
  }

  /** Schemas of every registered class, for `@griddle/lang`'s validator and printer. */
  schemas(): ComponentSchema[] {
    return this.all().map((i) => i.schema);
  }

  /**
   * A language-level registry (type name to schema) of everything registered here, plus
   * `extra` schemas (for example the built-ins of packages that are not loaded).
   *
   * @example
   * const problems = validate(file, registry.toSchemaRegistry());
   */
  toSchemaRegistry(...extra: Iterable<ComponentSchema>[]): Map<string, ComponentSchema> {
    return createRegistry(...extra, this.schemas());
  }
}
