/** `CircleCollider`: a circle. */
import type { Collider as RCollider, ColliderDesc } from "@dimforge/rapier2d-compat";
import { ColliderBase, MATERIAL } from "./collider-base";
import { fields } from "./fields";
import type { Rapier } from "./loader";

/**
 * A circle. `radius` is in px. `offsetX`/`offsetY` place the circle's bounding box relative to the
 * node's top-left corner; they may be fractional so a circle can sit on the center of an odd-sized sprite.
 *
 * @example
 * // grd: CircleCollider { radius: 2  restitution: 0.55 }
 */
export class CircleCollider extends ColliderBase {
  static {
    fields(this, {
      radius: { type: "int", min: 1 },
      offsetX: { step: 0.5 },
      offsetY: { step: 0.5 },
      ...MATERIAL,
    });
  }

  readonly __kind = 1;
  radius = 4;
  offsetX = 0;
  offsetY = 0;

  __desc(R: Rapier, s: number): ColliderDesc {
    return R.ColliderDesc.ball(this.radius / s);
  }
  __dim(i: number): number {
    return i === 0 ? this.radius : i === 1 ? 0 : i === 2 ? this.offsetX : this.offsetY;
  }
  __cx(): number {
    return this.offsetX + this.radius;
  }
  __cy(): number {
    return this.offsetY + this.radius;
  }
  __shape(col: RCollider, s: number): void {
    col.setRadius(this.radius / s);
  }
}
