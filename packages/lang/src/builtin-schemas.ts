/**
 * Component schemas for the built-in components.
 *
 * Field names, types and defaults follow the `CDEF` table in `design/mockup.html`. The
 * components themselves are implemented in later specs (`engine-components`, `physics-rapier`,
 * `fx-post-camera`); this module only describes their serialized shape so `.grd` files can be
 * validated and printed today. Later specs may replace it with schemas extracted from the
 * real classes.
 *
 * `PaletteLock.palette` lists the mockup's palette presets. The mockup's preset name
 * "moss mono" contains a space, which is not a `.grd` identifier, so it is spelled `moss_mono`.
 */
import type { ComponentSchema, FieldSchema } from "./schema";

const num = (key: string, d: number): FieldSchema => ({ key, type: "number", default: { t: "num", v: d } });
const int = (key: string, d: number): FieldSchema => ({ key, type: "int", default: { t: "num", v: d } });
const bool = (key: string, d: boolean): FieldSchema => ({ key, type: "bool", default: { t: "bool", v: d } });
const color = (key: string, d: string): FieldSchema => ({ key, type: "color", default: { t: "ident", v: d } });
const node = (key: string, d: string): FieldSchema => ({ key, type: "node", default: { t: "ident", v: d } });
const choice = (key: string, d: string, options: string[]): FieldSchema => ({
  key,
  type: "enum",
  default: { t: "ident", v: d },
  options,
});

const builtin = (type: string, category: string, fields: FieldSchema[]): ComponentSchema => ({
  type,
  category,
  fields,
  source: "builtin",
});

/** Schemas of every built-in component used by `examples/hud.grd` and `design/mockup.html`. */
export const BUILTIN_SCHEMAS: readonly ComponentSchema[] = [
  builtin("RigidBody", "Physics", [
    choice("body", "dynamic", ["dynamic", "kinematic", "fixed"]),
    num("gravityScale", 1),
    num("linearDamping", 0),
    bool("lockRotation", true),
    bool("ccd", false),
  ]),
  builtin("BoxCollider", "Physics", [
    int("width", 8),
    int("height", 8),
    int("offsetX", 0),
    int("offsetY", 0),
    num("restitution", 0),
    num("friction", 0.5),
    bool("sensor", false),
  ]),
  builtin("CircleCollider", "Physics", [int("radius", 4), num("restitution", 0), bool("sensor", false)]),
  builtin("HitFlash", "Effects", [color("color", "r"), int("frames", 4)]),
  builtin("ParticleBurst", "Effects", [int("count", 8), color("color", "y"), num("speed", 40), num("life", 0.5)]),
  builtin("DamageTrail", "Effects", [color("color", "r"), int("hold", 350), num("rate", 45)]),
  builtin("Lifetime", "Behaviour", [num("seconds", 5), num("blinkLast", 1)]),
  builtin("SineMotion", "Behaviour", [num("speedX", -30), int("amplitude", 3), num("frequency", 2)]),
  builtin("Camera", "Camera", [int("width", 96), int("height", 64), bool("pixelSnap", true), color("background", "k")]),
  builtin("CameraShake", "Camera", [int("amplitude", 2), num("decay", 10)]),
  builtin("CameraFollow", "Camera", [node("target", "ghost"), int("deadzone", 8)]),
  builtin("Scanlines", "Post-processing", [num("strength", 0.25)]),
  builtin("DitherVignette", "Post-processing", [num("radius", 0.7), num("softness", 0.6)]),
  builtin("PaletteLock", "Post-processing", [
    choice("palette", "artboard", ["artboard", "sweetie", "dusk", "swamp", "moss_mono"]),
  ]),
  builtin("Outline", "Post-processing", [color("color", "p")]),
];
