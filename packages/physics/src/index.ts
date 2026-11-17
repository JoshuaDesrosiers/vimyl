/**
 * @griddle/physics: Rapier 2D physics for Griddle.
 *
 * Components (`RigidBody`, `BoxCollider`, `CircleCollider`, `CapsuleCollider`, `FixedJoint`,
 * `RevoluteJoint`, `PrismaticJoint`, `RopeJoint`, `KinematicMover`) work in pixels. The Rapier wasm
 * is loaded lazily by {@link ensurePhysics}, and only for scenes that use these components.
 *
 * @example
 * import { RigidBody } from "@griddle/physics";
 *
 * export class PlayerController extends Component {
 *   private body!: RigidBody;
 *   start() { this.body = this.require(RigidBody); }
 *   update() { this.body.velocity.x = input.axis("x") * 48; }
 * }
 */

export { RigidBody, BODY_TYPES } from "./rigid-body";
export { BoxCollider, CapsuleCollider, CircleCollider } from "./colliders";
export { FixedJoint, PrismaticJoint, RevoluteJoint, RopeJoint } from "./joints";
export { KinematicMover } from "./kinematic-mover";

export { ensurePhysics, isPhysicsLoaded, loadOrReport, resetPhysicsLoader } from "./loader";
export type { EnsureOptions, Rapier, RapierLoader } from "./loader";
export { PhysicsWorld, STATIC_BODY, attachPhysics, worldOf } from "./world";
export {
  DEFAULT_LAYER,
  DEFAULT_SETTINGS,
  MAX_LAYERS,
  layerIndex,
  physicsNode,
  physicsSettings,
  resolveLayers,
  toMeters,
  toPixels,
} from "./settings";
export type { WorldSettings } from "./settings";
export { PHYSICS_COMPONENTS, physicsSettingsOf, usesPhysics } from "./uses";
export { loadSceneWithPhysics } from "./load";
export type { PhysicsLoadOptions, PhysicsLoadResult } from "./load";
export { physicsComponents, registerPhysics } from "./register";
export { DebugLines, debugRender } from "./debug";
export { configure, stateHash } from "./tools";

/** Every diagnostic code this package reports. A test keeps this list and the emitting code in sync. */
export const PHYSICS_DIAGNOSTIC_CODES = ["physics/load-failed", "physics/unknown-layer", "physics/joint-body"] as const;
