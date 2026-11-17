/**
 * TEST-ONLY schema fixture for the example scripts in `examples/scripts/`.
 *
 * In the product these schemas come from `@griddle/core`'s `extractSchema()`, which reads the
 * `@field` metadata (see the `engine-components` spec). That does not exist yet, so this file
 * transcribes the `@field` declarations by hand:
 *
 * - `@field({ min: 0, max: 200 }) speed = 48;` becomes a `number` field with min/max and default 48.
 * - `@field({ type: "data" }) player!: DataRef<"Player">;` becomes a `data` field.
 * - `@field({ type: "prefab" }) gem!: Prefab;` becomes a `prefab` field.
 *
 * The scripts declare no initializer for `data` and `prefab` fields. The defaults below
 * (`Player`, `Gem`, `Bat`) follow `design/mockup.html`, where the editor wires them by type
 * name, so `Spawner { }` in `examples/hud.grd` refers to the `Gem` and `Bat` prefabs.
 */
import type { ComponentSchema, FieldSchema } from "./schema";

const num = (key: string, d: number, extra: { min?: number; max?: number } = {}): FieldSchema => ({
  key,
  type: "number",
  default: { t: "num", v: d },
  ...extra,
});
const ref = (key: string, type: "data" | "prefab", d: string): FieldSchema => ({
  key,
  type,
  default: { t: "ident", v: d },
});
const script = (type: string, fields: FieldSchema[]): ComponentSchema => ({
  type,
  category: "Scripts",
  fields,
  source: { script: `./scripts/${type}.ts` },
});

/** Schemas of `PlayerController`, `Spawner`, `Pickup`, `Damager` and `DamageTrail`. */
export const EXAMPLE_SCRIPT_SCHEMAS: readonly ComponentSchema[] = [
  script("PlayerController", [
    num("speed", 48, { min: 0, max: 200 }),
    num("jumpVelocity", 120, { min: 0 }),
    num("coyoteMs", 80, { min: 0, max: 500 }),
    ref("player", "data", "Player"),
  ]),
  script("Spawner", [
    num("intervalMin", 700),
    num("intervalMax", 1300),
    num("batChance", 0.35, { min: 0, max: 1 }),
    ref("gem", "prefab", "Gem"),
    ref("bat", "prefab", "Bat"),
  ]),
  script("Pickup", [num("score", 10, { min: 0 })]),
  script("Damager", [num("damage", 12, { min: 0 }), num("knockback", 50)]),
  script("DamageTrail", [num("hold", 350, { min: 0 }), num("rate", 45, { min: 1 }), ref("player", "data", "Player")]),
];
