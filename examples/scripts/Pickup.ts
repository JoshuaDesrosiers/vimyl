import { Component, field, type Collision } from "@griddle/engine";
import { ParticleBurst } from "@griddle/fx";
import { PlayerController } from "./PlayerController";

/** Collected on contact: adds score, bursts, disappears. */
export class Pickup extends Component {
  @field({ min: 0 }) score = 10;

  onCollisionEnter(hit: Collision) {
    const player = hit.node.get(PlayerController);
    if (!player) return;
    player.player.score += this.score;              // bound text updates itself
    this.get(ParticleBurst)?.play();
    this.node.destroy();
  }
}
