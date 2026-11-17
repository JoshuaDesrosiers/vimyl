/** `ParticleBurst`: palette-colored pixels thrown from the node. */
import { Component, fields } from "@griddle/core";
import { locate } from "./locate";
import { BURST_COLOR, BURST_COUNT, BURST_GRAVITY, BURST_LIFE, BURST_SPEED } from "./particles";
import { fxOf } from "./state";

/** The numbers of the burst being emitted (see `ParticlePool.burst`). Shared: `play` runs to the end before another starts. */
const burst = new Float64Array(7);

/**
 * Emits `count` particles (1 to 64) of one palette color when `play()` is called. They fly out at up to `speed` px/s, fall
 * with `gravity` px/s squared and vanish after `life` seconds. Particles live in the scene's pool, so they outlive
 * the node (a pickup can burst and be destroyed in the same frame), and they are drawn as whole pixels in the
 * same draw call as the sprites.
 *
 * @example
 * this.get(ParticleBurst)?.play();
 * // grd: ParticleBurst { count: 10 }
 */
export class ParticleBurst extends Component {
  static category = "Effects";
  static {
    fields(this, {
      count: { type: "int", min: 1, max: 64 },
      color: { type: "color" },
      speed: { min: 0, tooltip: "Fastest particle, px/s" },
      life: { min: 0.05, step: 0.05, tooltip: "Seconds a particle lives" },
      gravity: { tooltip: "Downward acceleration, px/s squared" },
    });
  }
  count = 8;
  color = "y";
  speed = 40;
  life = 0.5;
  gravity = 150;

  /**
   * Emits the burst at the center of the node.
   *
   * @example
   * burst.play();
   */
  play(): void {
    const fx = fxOf(this.scene);
    fx.tick(); // age what is in the pool up to now first, so the new particles start at age 0
    locate(fx, this.node, burst); // x, y
    burst[BURST_COUNT] = this.count < 1 ? 1 : this.count > 64 ? 64 : this.count | 0;
    burst[BURST_SPEED] = this.speed;
    burst[BURST_LIFE] = this.life;
    burst[BURST_GRAVITY] = this.gravity;
    burst[BURST_COLOR] = this.color.charCodeAt(0);
    fx.pool.burst(fx.rng, burst);
  }
}

