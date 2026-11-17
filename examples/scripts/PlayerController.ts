import { Component, field, input, type DataRef } from "@griddle/engine";
import { RigidBody } from "@griddle/physics";

/** Runs on the ghost. @field values are saved in hud.grd and shown in the inspector. */
export class PlayerController extends Component {
  @field({ min: 0, max: 200 }) speed = 48;          // px / s
  @field({ min: 0 }) jumpVelocity = 120;            // px / s
  @field({ min: 0, max: 500 }) coyoteMs = 80;
  @field({ type: "data" }) player!: DataRef<"Player">;

  private body!: RigidBody;
  private lastGrounded = 0;

  start() {
    this.body = this.require(RigidBody);            // sibling component (reports a diagnostic if missing)
  }

  update(dt: number) {
    if (this.player.hp <= 0) return;
    this.body.velocity.x = input.axis("x") * this.speed;
    if (this.body.grounded) this.lastGrounded = this.time.now;
    const coyote = this.time.now - this.lastGrounded < this.coyoteMs;
    if (input.pressed("jump") && coyote) this.body.velocity.y = -this.jumpVelocity;
  }
}
