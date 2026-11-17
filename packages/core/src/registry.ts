/**
 * The component registry with schema extraction.
 *
 * Extends the lean `RuntimeRegistry` with what the editor, tests and tools need: reading
 * `@field` metadata from classes and modules. Shipped games use `RuntimeRegistry` directly
 * with schemas written at export time, which keeps the extraction code out of the bundle.
 */
import type { ComponentSchema } from "@griddle/lang";
import type { ComponentClass } from "./component";
import { extractClass, extractModule, type ExtractOptions } from "./extract";
import { RuntimeRegistry } from "./runtime-registry";
import type { CoreDiagnostic } from "./types";

/**
 * Registry of component classes that extracts schemas itself.
 *
 * @example
 * const registry = new ComponentRegistry();
 * registry.registerModule(await import("./scripts/Spawner"), { source: { script: "./scripts/Spawner.ts" } });
 */
export class ComponentRegistry extends RuntimeRegistry {
  /**
   * Extracts and registers a class under `name`. Returns the diagnostics found.
   *
   * @example
   * const problems = registry.registerClass("Spin", Spin);
   */
  registerClass(name: string, ctor: ComponentClass, options: ExtractOptions = {}): CoreDiagnostic[] {
    const { schema, diagnostics } = extractClass(name, ctor, options);
    this.register(name, ctor, schema);
    return diagnostics;
  }

  /**
   * Registers every exported component class of a module under its export name.
   *
   * @example
   * registry.registerModule(await import("@griddle/fx"), { source: "builtin", category: "Effects" });
   */
  registerModule(mod: Readonly<Record<string, unknown>>, options: ExtractOptions = {}): CoreDiagnostic[] {
    const { classes, diagnostics } = extractModule(mod, options);
    for (const c of classes) this.register(c.name, c.ctor, c.schema);
    return diagnostics;
  }

  protected override describe(name: string, ctor: ComponentClass): ComponentSchema {
    return extractClass(name, ctor, {}).schema;
  }
}
