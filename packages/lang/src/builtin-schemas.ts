/**
 * Component schemas for the built-in components.
 *
 * Field names, types and defaults follow the `CDEF` table in `design/mockup.html`. The
 * components themselves are implemented in their own packages (`@griddle/physics`, later
 * `@griddle/fx`); this module only describes their serialized shape so `.grd` files can be
 * validated and printed without loading them. A test in each package checks that the schemas
 * extracted from its real classes equal the entries here.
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
const text = (key: string, d: string, tooltip?: string): FieldSchema => ({
  key,
  type: "text",
  default: { t: "str", v: d },
  ...(tooltip === undefined ? {} : { tooltip }),
});
const names = (key: string, tooltip: string): FieldSchema => ({
  key,
  type: "list",
  of: "text",
  default: { t: "list", items: [] },
  tooltip,
});
const choice = (key: string, d: string, options: string[]): FieldSchema => ({
  key,
  type: "enum",
  default: { t: "ident", v: d },
  options,
});

/** Fields every collider has: material, sensor flag, collision layer and mask. Layer names come from the artboard's `physics { layers [...] }`. */
const material = (): FieldSchema[] => [
  { ...num("restitution", 0), min: 0, step: 0.05 },
  { ...num("friction", 0.5), min: 0, step: 0.05 },
  { ...num("density", 1), min: 0, step: 0.1 },
  bool("sensor", false),
  text("layer", "default", "Collision layer"),
  names("mask", "Layers it collides with; empty means all"),
];

/** The anchor fields every joint has: a point on this body and one on the target, in px from each node's origin. */
const joint = (): FieldSchema[] => [
  { ...node("target", ""), tooltip: "The other node of the joint. Empty anchors the joint to the world." },
  num("anchorX", 0),
  num("anchorY", 0),
  num("targetAnchorX", 0),
  num("targetAnchorY", 0),
  bool("collideConnected", false),
];

/** Every fx component that moves or flashes the picture has this switch (accessibility: `prefers-reduced-motion`). */
const reducedMotion = (): FieldSchema => ({
  ...bool("respectReducedMotion", true),
  tooltip: "Turn this effect off while the player's system asks for reduced motion",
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
    { ...num("gravityScale", 1), step: 0.1 },
    { ...num("linearDamping", 0), min: 0, step: 0.1 },
    { ...num("angularDamping", 0), min: 0, step: 0.1 },
    bool("lockRotation", true),
    bool("ccd", false),
    { ...num("mass", 0), min: 0, tooltip: "Total mass in kg; 0 uses the collider densities" },
    names("groundMask", "Layers that count as ground; empty means all"),
  ]),
  builtin("BoxCollider", "Physics", [
    { ...int("width", 8), min: 1 },
    { ...int("height", 8), min: 1 },
    int("offsetX", 0),
    int("offsetY", 0),
    ...material(),
  ]),
  builtin("CircleCollider", "Physics", [
    { ...int("radius", 4), min: 1 },
    { ...num("offsetX", 0), step: 0.5 },
    { ...num("offsetY", 0), step: 0.5 },
    ...material(),
  ]),
  builtin("CapsuleCollider", "Physics", [
    { ...int("width", 6), min: 1 },
    { ...int("height", 12), min: 1 },
    int("offsetX", 0),
    int("offsetY", 0),
    ...material(),
  ]),
  builtin("FixedJoint", "Physics", joint()),
  builtin("RevoluteJoint", "Physics", [
    ...joint(),
    bool("limit", false),
    { ...num("minAngle", -45), tooltip: "Lower angle limit in degrees" },
    { ...num("maxAngle", 45), tooltip: "Upper angle limit in degrees" },
    { ...num("motorSpeed", 0), tooltip: "Target speed in degrees per second" },
    { ...num("motorForce", 0), min: 0, tooltip: "Strongest torque the motor may use. 0 turns the motor off." },
  ]),
  builtin("PrismaticJoint", "Physics", [
    ...joint(),
    num("axisX", 1),
    num("axisY", 0),
    bool("limit", false),
    { ...num("minDistance", -16), tooltip: "Lower limit along the axis, in px" },
    { ...num("maxDistance", 16), tooltip: "Upper limit along the axis, in px" },
  ]),
  builtin("RopeJoint", "Physics", [
    ...joint(),
    { ...num("length", 0), min: 0, tooltip: "Rope length in px. 0 uses the distance between the anchors when the joint is created." },
  ]),
  builtin("KinematicMover", "Physics", [
    { ...num("snapToGround", 2), min: 0, tooltip: "Stay on the ground over drops up to this many px" },
    { ...num("maxSlope", 50), min: 0, max: 89, tooltip: "Steepest slope the character climbs, in degrees" },
    { ...num("stepHeight", 3), min: 0, tooltip: "Highest ledge the character steps onto, in px. 0 turns stepping off." },
    { ...num("stepWidth", 2), min: 0, tooltip: "Room needed on top of a ledge to step onto it, in px" },
  ]),
  builtin("HitFlash", "Effects", [
    color("color", "r"),
    { ...int("frames", 4), min: 1, max: 10, tooltip: "Frames the sprite stays tinted (at most 10)" },
    reducedMotion(),
  ]),
  builtin("ParticleBurst", "Effects", [
    { ...int("count", 8), min: 1, max: 64 },
    color("color", "y"),
    { ...num("speed", 40), min: 0, tooltip: "Fastest particle, px/s" },
    { ...num("life", 0.5), min: 0.05, step: 0.05, tooltip: "Seconds a particle lives" },
    { ...num("gravity", 150), tooltip: "Downward acceleration, px/s squared" },
  ]),
  builtin("DamageTrail", "Effects", [
    color("color", "r"),
    { ...int("hold", 350), min: 0, tooltip: "Milliseconds the lost segment stays before it shrinks" },
    { ...num("rate", 45), min: 1, tooltip: "Percent of the bar the trail shrinks per second" },
  ]),
  builtin("Lifetime", "Behaviour", [
    { ...num("seconds", 5), min: 0 },
    { ...num("blinkLast", 1), min: 0, tooltip: "Seconds before the end during which the node blinks" },
    reducedMotion(),
  ]),
  builtin("SineMotion", "Behaviour", [num("speedX", -30), int("amplitude", 3), num("frequency", 2)]),
  builtin("Camera", "Camera", [
    { ...int("width", 96), min: 1 },
    { ...int("height", 64), min: 1 },
    bool("pixelSnap", true),
    color("background", "k"),
  ]),
  builtin("CameraShake", "Camera", [{ ...int("amplitude", 2), min: 0 }, { ...num("decay", 10), min: 0 }, reducedMotion()]),
  builtin("CameraFollow", "Camera", [
    node("target", "ghost"),
    { ...int("deadzone", 8), min: 0 },
    {
      key: "bounds",
      type: "list",
      of: "number",
      default: { t: "list", items: [] },
      tooltip: "World limits of the view as minX, minY, maxX, maxY; empty means none",
    },
  ]),
  builtin("Scanlines", "Post-processing", [{ ...num("strength", 0.25), min: 0, max: 1, step: 0.05 }]),
  builtin("DitherVignette", "Post-processing", [
    { ...num("radius", 0.7), min: 0, max: 2, step: 0.05 },
    { ...num("softness", 0.6), min: 0.01, max: 2, step: 0.05 },
  ]),
  builtin("PaletteLock", "Post-processing", [
    choice("palette", "artboard", ["artboard", "sweetie", "dusk", "swamp", "moss_mono"]),
  ]),
  builtin("Outline", "Post-processing", [color("color", "p")]),
  builtin("Accessible", "Accessibility", [
    {
      ...choice("role", "none", ["none", "button", "progressbar", "slider", "checkbox", "text", "heading", "dialog", "img"]),
      tooltip: "What this node is to a screen reader. `none` leaves the node out of the accessible tree",
    },
    text("label", "", "Accessible name. Empty uses the node's own text, or its id"),
    text("description", "", "Longer help text read after the name"),
    {
      ...choice("announce", "off", ["off", "polite", "assertive"]),
      tooltip: "Announce changes of a text node in a live region (at most one announcement per 500 ms)",
    },
    { ...int("tabIndex", 0), min: 0, tooltip: "0 follows scene order; a positive number moves the control earlier in the Tab order" },
    { ...bool("hidden", false), tooltip: "Keep this node out of the accessible tree" },
    { ...num("valueMin", 0), tooltip: "progressbar and slider: the value at 0%" },
    { ...num("valueMax", 100), tooltip: "progressbar and slider: the value at 100%" },
    { ...bool("checked", false), tooltip: "checkbox: its state" },
  ]),
];
