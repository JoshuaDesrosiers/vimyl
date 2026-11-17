/** `SineMotion`: drifts sideways while bobbing up and down. */
import { Component, NF, fields } from "@griddle/core";

/**
 * Moves the node horizontally at `speedX` px/s and bobs it vertically by `amplitude` px at `frequency` Hz around the
 * height it had when it started. The renderer rounds the position to whole pixels.
 *
 * @example
 * // grd: SineMotion { speedX: -30  amplitude: 3  frequency: 2 }
 */
export class SineMotion extends Component {
  static category = "Behaviour";
  static {
    fields(this, { speedX: {}, amplitude: { type: "int" }, frequency: {} });
  }
  speedX = -30;
  amplitude = 3;
  frequency = 2;

  private baseY = 0;
  private bornAt = 0;

  start(): void {
    this.baseY = this.scene.py[this.node.slot]!;
    this.bornAt = this.scene.time.now;
  }

  update(dt: number): void {
    const scene = this.scene;
    const slot = this.node.slot;
    const age = (scene.time.now - this.bornAt) / 1000;
    scene.px[slot] = scene.px[slot]! + this.speedX * dt;
    scene.py[slot] = this.baseY + Math.sin(age * this.frequency * Math.PI * 2) * this.amplitude;
    scene.flags[slot] = scene.flags[slot]! | NF.dirty;
  }
}

