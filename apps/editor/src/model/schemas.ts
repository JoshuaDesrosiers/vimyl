/**
 * Component schemas as the inspector uses them: the registry (built-ins plus scripts), the category order and
 * colors, the glyph of each field type, and the Add component menu. Nothing here is specific to one component.
 */
import { BUILTIN_SCHEMAS, createRegistry, type ComponentNode, type ComponentSchema, type FieldSchema, type FieldType, type SchemaRegistry, type Value } from "@griddle/lang";
import type { MenuEntry } from "../theme/Menu";

/** The categories of the Add component menu, in order. */
export const CATEGORY_ORDER = ["Physics", "Effects", "Behaviour", "Camera", "Post-processing", "Accessibility", "Scripts"] as const;

/** CSS class (design-system.md: categories carry a text label as well as a color) for a category tag. */
export function categoryClass(category: string): string {
  return `cat cat-${category.toLowerCase().replace(/[^a-z]+/g, "-")}`;
}

/** The glyph of a field type: `#` number, `?` bool, `~` enum, `*` color, `@` reference, `$` data. Color is never the only signal. */
export function fieldGlyph(type: FieldType): string {
  switch (type) {
    case "number":
    case "int":
      return "#";
    case "bool":
      return "?";
    case "enum":
      return "~";
    case "color":
      return "*";
    case "node":
    case "prefab":
    case "asset":
      return "@";
    case "data":
      return "$";
    case "vec2":
      return "+";
    case "text":
      return '"';
    case "list":
      return "[";
  }
}

/** A short name for a field type, used as the accessible description of its glyph. */
export function fieldTypeName(type: FieldType): string {
  return type === "vec2" ? "vector" : type;
}

/**
 * The registry the validator, the printer and the inspector share: the built-ins, then the schemas of the project's scripts.
 *
 * @example
 * const registry = buildRegistry(scriptSchemas);
 */
export function buildRegistry(scriptSchemas: readonly ComponentSchema[]): Map<string, ComponentSchema> {
  return createRegistry(BUILTIN_SCHEMAS, scriptSchemas);
}

/** The default of one field, as written in a component block. */
export function defaultOf(fs: FieldSchema): Value {
  return fs.default;
}

/** The value of `key` on `c`, or the schema default when it is not written. */
export function valueOf(c: ComponentNode, fs: FieldSchema): Value {
  for (const f of c.fields) if (f.key === fs.key) return f.value;
  return fs.default;
}

/** Whether the field is written in the component (differs from the default, or was written by hand). */
export function isWritten(c: ComponentNode, key: string): boolean {
  return c.fields.some((f) => f.key === key);
}

/** Fields of a component block that its schema does not know: shown as warnings, and kept when saving. */
export function unknownFields(c: ComponentNode, schema: ComponentSchema | undefined): string[] {
  if (schema === undefined) return c.fields.map((f) => f.key);
  const known = new Set(schema.fields.map((f) => f.key));
  return c.fields.filter((f) => !known.has(f.key)).map((f) => f.key);
}

/** Categories present in the registry, in menu order, with unknown ones last (alphabetically). */
export function categoriesOf(registry: SchemaRegistry): string[] {
  const present = new Set<string>();
  for (const s of registry.values()) present.add(s.category);
  const known = CATEGORY_ORDER.filter((c) => present.has(c));
  const rest = [...present].filter((c) => !(CATEGORY_ORDER as readonly string[]).includes(c)).sort();
  return [...known, ...rest];
}

/** Id of the "new script component" command in the Add component menu. */
export const NEW_SCRIPT_ID = "__new-script__";

/**
 * The entries of the Add component menu: one group per category, plus "New script component" at the end.
 * `hide` lists component types that cannot be added again (they are already on the target).
 *
 * @example
 * const entries = addComponentEntries(registry, new Set(["RigidBody"]));
 */
export function addComponentEntries(registry: SchemaRegistry, hide: ReadonlySet<string> = new Set()): MenuEntry[] {
  const entries: MenuEntry[] = [];
  for (const cat of categoriesOf(registry)) {
    const items = [...registry.values()]
      .filter((s) => s.category === cat && !hide.has(s.type))
      .sort((a, b) => a.type.localeCompare(b.type))
      .map((s) => ({ id: s.type, label: s.type }));
    if (items.length > 0) entries.push({ kind: "group", label: cat, className: categoryClass(cat), items });
  }
  entries.push({ kind: "separator" }, { kind: "item", id: NEW_SCRIPT_ID, label: "New script component" });
  return entries;
}
