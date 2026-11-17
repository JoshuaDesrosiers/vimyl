/**
 * TEST-ONLY stand-ins for the built-in components that `examples/scripts/*.ts` import from
 * `@griddle/physics` and `@griddle/fx`. They declare the same `@field`s as the schemas in
 * `@griddle/lang`'s `BUILTIN_SCHEMAS` (a test checks that) and expose the methods the
 * scripts call. The real implementations come with the `physics-rapier` and `fx-post-camera` specs.
 */
import { Component } from "./component";
import { field } from "./field";
import type { PhysicsBody, Vec2 } from "./types";

/** Physics body stand-in: scripts write `velocity`, read `grounded`, call `applyImpulse`. */
export class RigidBody extends Component implements PhysicsBody {
  static category = "Physics";
  @field({ type: "enum", options: ["dynamic", "kinematic", "fixed"] }) body = "dynamic";
  @field() gravityScale = 1;
  @field() linearDamping = 0;
  @field() lockRotation = true;
  @field() ccd = false;

  velocity: Vec2 = { x: 0, y: 0 };
  grounded = false;
  impulses: Vec2[] = [];

  applyImpulse(impulse: Vec2): void {
    this.impulses.push({ x: impulse.x, y: impulse.y });
  }
}

/** Records `play()` calls. */
export class HitFlash extends Component {
  static category = "Effects";
  @field({ type: "color" }) color = "r";
  @field({ type: "int" }) frames = 4;
  plays = 0;
  play(): void {
    this.plays++;
  }
}

/** Records `play()` calls. */
export class ParticleBurst extends Component {
  static category = "Effects";
  @field({ type: "int" }) count = 8;
  @field({ type: "color" }) color = "y";
  @field() speed = 40;
  @field() life = 0.5;
  plays = 0;
  play(): void {
    this.plays++;
  }
}

/** Records `kick()` calls. */
export class CameraShake extends Component {
  static category = "Camera";
  @field({ type: "int" }) amplitude = 2;
  @field() decay = 10;
  kicks = 0;
  kick(): void {
    this.kicks++;
  }
}
