/** `DamageTrail`: the lost part of a bar lingers, then shrinks. */
import { Component, fields } from "@griddle/core";
import { fxOf } from "./state";

/**
 * On a progress node: when the value drops, the lost segment stays in `color` for `hold` ms, then shrinks to the new
 * value at `rate` percent of the bar per second. A value that rises snaps the trail to it, so the trail is never
 * shorter than the value. The renderer draws it right of the fill.
 *
 * @example
 * // grd: progress hp_fill: fill bind Player.hp / 100 { DamageTrail { } }
 */
export class DamageTrail extends Component {
  static category = "Effects";
  static {
    fields(this, {
      color: { type: "color" },
      hold: { type: "int", min: 0, tooltip: "Milliseconds the lost segment stays before it shrinks" },
      rate: { min: 1, tooltip: "Percent of the bar the trail shrinks per second" },
    });
  }
  color = "r";
  hold = 350;
  rate = 45;

  /** The trail end, 0..1 of the bar. Never below the node's value. */
  trail = 0;
  private prev = 0;
  private dropAt = -1e9;

  start(): void {
    const v = this.scene.pvalue[this.node.slot]!;
    this.trail = v;
    this.prev = v;
    this.dropAt = -1e9;
  }

  /** After the bindings have written the value this frame. */
  lateUpdate(dt: number): void {
    const slot = this.node.slot;
    const v = this.scene.pvalue[slot]!;
    const now = this.scene.time.now;
    if (v < this.prev) this.dropAt = now;
    this.prev = v;
    if (this.trail <= v) this.trail = v;
    else if (now - this.dropAt >= this.hold) {
      const t = this.trail - (this.rate / 100) * dt;
      this.trail = t < v ? v : t;
    }
    fxOf(this.scene).setTrail(slot, this.trail, this.color.charCodeAt(0));
  }

  onDisable(): void {
    fxOf(this.scene).clearTrail(this.node.slot);
  }
}

