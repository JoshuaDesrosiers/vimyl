/** `DitherVignette`: an ordered-dither fade to the palette's darkest color. */
import { fields } from "@griddle/core";
import { DitherVignettePass } from "@griddle/render";
import { PostEffect } from "./post-effect";
import type { PassContext } from "./state";

/**
 * Fades the picture toward the corners to the palette's darkest color with a Bayer 4x4 dither. `radius` is
 * the distance from the center where the fade starts (0 = center, 1 = edge midpoints, 1.41 = corners);
 * `softness` is how far the dither band reaches beyond it.
 *
 * @example
 * // grd: DitherVignette { radius: 0.7  softness: 0.6 }
 */
export class DitherVignette extends PostEffect {
  static {
    fields(this, { radius: { min: 0, max: 2, step: 0.05 }, softness: { min: 0.01, max: 2, step: 0.05 } });
  }
  radius = 0.7;
  softness = 0.6;
  readonly pass = new DitherVignettePass();

  sync(ctx: PassContext): void {
    const p = this.pass;
    // Each only when it changed: copying a number between two objects can cost a heap number every frame.
    if (p.radius !== this.radius) p.radius = this.radius;
    if (p.softness !== this.softness) p.softness = this.softness;
    const darkest = ctx.assets.darkest;
    if (p.color !== darkest) p.color = darkest;
  }
}

