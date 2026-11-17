/** `Lifetime`: destroys the node after a while, blinking at the end. */
import { Component, NF, fields } from "@griddle/core";
import { fxOf } from "./state";

/** Milliseconds each blink phase (shown, hidden) lasts: 4 changes a second, 2 flashes a second. */
export const BLINK_PHASE_MS = 250;

/**
 * Destroys its node after `seconds` of scene time. During the last `blinkLast` seconds the node blinks, hidden
 * every other 250 ms. A hidden phase is a flash, so it asks the flash guard first; when the guard refuses, the node stays shown.
 * With `respectReducedMotion` on (the default) it does not blink while the player asks for reduced motion.
 *
 * @example
 * // grd: Lifetime { seconds: 5  blinkLast: 1 }
 */
export class Lifetime extends Component {
  static category = "Behaviour";
  static {
    fields(this, {
      seconds: { min: 0 },
      blinkLast: { min: 0, tooltip: "Seconds before the end during which the node blinks" },
      respectReducedMotion: { tooltip: "Turn this effect off while the player's system asks for reduced motion" },
    });
  }
  seconds = 5;
  blinkLast = 1;
  respectReducedMotion = true;

  private bornAt = 0;
  private hidden = false;

  start(): void {
    this.bornAt = this.scene.time.now;
    this.hidden = false;
  }

  /** Seconds the node has lived. */
  get age(): number {
    return (this.scene.time.now - this.bornAt) / 1000;
  }

  update(): void {
    const scene = this.scene;
    const now = scene.time.now;
    const ageMs = now - this.bornAt;
    const endMs = this.seconds * 1000;
    if (ageMs >= endMs) {
      this.node.destroy();
      return;
    }
    const blinkFrom = endMs - this.blinkLast * 1000;
    let hide = false;
    if (this.blinkLast > 0 && ageMs >= blinkFrom) {
      const fx = fxOf(scene);
      if (!(this.respectReducedMotion && fx.motion.on)) {
        const phase = Math.floor((ageMs - blinkFrom) / BLINK_PHASE_MS);
        hide = (phase & 1) === 1;
        // Only the start of a hidden phase is a flash that needs permission; the phase goes on while it lasts.
        if (hide && !this.hidden && !fx.guard.requestClock(this.node.slot, scene.time)) hide = false;
      }
    }
    if (hide !== this.hidden) {
      this.hidden = hide;
      const flags = scene.flags;
      const slot = this.node.slot;
      flags[slot] = hide ? (flags[slot]! & ~NF.visible) | NF.dirty : flags[slot]! | NF.visible | NF.dirty;
    }
  }

  onDisable(): void {
    if (this.hidden) {
      this.hidden = false;
      this.node.visible = true;
    }
  }
}

