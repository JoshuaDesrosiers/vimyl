/** `Scanlines`: darkens every odd row. */
import { fields } from "@griddle/core";
import { ScanlinesPass } from "@griddle/render";
import { PostEffect } from "./post-effect";

/**
 * Darkens every odd row of the camera's picture by `strength` (0 = unchanged, 1 = black).
 *
 * @example
 * // grd: Scanlines { strength: 0.18 }
 */
export class Scanlines extends PostEffect {
  static {
    fields(this, { strength: { min: 0, max: 1, step: 0.05 } });
  }
  strength = 0.25;
  readonly pass = new ScanlinesPass();

  sync(): void {
    // Only when it changed: copying a fraction between two objects can cost a heap number each time.
    if (this.pass.strength !== this.strength) this.pass.strength = this.strength;
  }
}

