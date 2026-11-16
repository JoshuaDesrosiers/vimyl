import { Component, field, type Collision } from "@griddle/engine";
import { HitFlash, CameraShake } from "@griddle/fx";
import { PlayerController } from "./PlayerController";

/** Hurts the player on touch (sensor collider), with knockback. */
export class Damager extends Component {
  @field({ min: 0 }) damage = 12;
  @field() knockback = 50;

  onTriggerEnter(hit: Collision) {
    const player = hit.node.get(PlayerController);
    if (!player) return;
    player.player.hp -= this.damage;                // bar shrinks, red trail lingers
    player.player.isHurt();                         // fires the Hud_Logic trigger
    hit.body.applyImpulse({ x: Math.sign(hit.node.x - this.node.x) * this.knockback, y: -60 });
    hit.node.get(HitFlash)?.play();
    this.scene.camera.get(CameraShake)?.kick();
    this.node.destroy();
  }
}
