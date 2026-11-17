/**
 * Registering the physics components with a component registry.
 *
 * A game that ships with a `RuntimeRegistry` uses `registerPhysics`: the schemas come from
 * `@griddle/lang`'s `BUILTIN_SCHEMAS` (a test checks they equal what `@field` extraction finds).
 * The editor and tests, which use `ComponentRegistry`, can instead `registerModule(physicsComponents)`.
 */
import { BUILTIN_SCHEMAS, type ComponentSchema } from "@griddle/lang";
import type { RuntimeRegistry } from "@griddle/core";
import { BoxCollider, CapsuleCollider, CircleCollider } from "./colliders";
import { FixedJoint, PrismaticJoint, RevoluteJoint, RopeJoint } from "./joints";
import { KinematicMover } from "./kinematic-mover";
import { RigidBody } from "./rigid-body";

/** Every component class of this package, by `.grd` type name. */
export const physicsComponents = {
  RigidBody,
  BoxCollider,
  CircleCollider,
  CapsuleCollider,
  FixedJoint,
  RevoluteJoint,
  PrismaticJoint,
  RopeJoint,
  KinematicMover,
};

/**
 * Registers every physics component, each with its schema from `schemas` (the built-ins by default).
 *
 * @example
 * const registry = new RuntimeRegistry();
 * registerPhysics(registry);
 */
export function registerPhysics(registry: RuntimeRegistry, schemas: Iterable<ComponentSchema> = BUILTIN_SCHEMAS): void {
  const byType = new Map<string, ComponentSchema>();
  for (const s of schemas) byType.set(s.type, s);
  for (const [name, ctor] of Object.entries(physicsComponents)) {
    const schema = byType.get(name);
    if (schema === undefined) throw new Error(`no schema for physics component ${name}`);
    registry.register(name, ctor, schema);
  }
}

