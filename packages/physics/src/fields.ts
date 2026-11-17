/**
 * Declaring the serialized fields of the built-in components.
 *
 * It is the same metadata `@field` writes (`defineField` is `@field`'s programmatic form), so the
 * inspector, the serializer and `extractSchema` see no difference. The built-ins use it, rather than
 * the decorator, for two reasons: the decorator helpers are not shipped, and each component sits in a
 * file of its own with its `fields(...)` call in a static block, so a game that does not use the component does not ship it.
 */
import { defineField, type FieldOptions } from "@griddle/core";

/**
 * Declares fields on `ctor`, in the order of the table's keys. A field's type and default come from
 * the class's initializer, exactly as for `@field`.
 *
 * @example
 * class Spin extends Component { speed = 1; }
 * fields(Spin, { speed: { min: 0 } });
 */
export function fields(ctor: object, table: Readonly<Record<string, FieldOptions>>): void {
  for (const key in table) defineField(ctor, key, table[key]);
}
