/** `CapsuleCollider`: an upright capsule. */
import type { Collider as RCollider, ColliderDesc } from "@dimforge/rapier2d-compat";
import { ColliderBase, MATERIAL } from "./collider-base";
import { fields } from "./fields";
import type { Rapier } from "./loader";

/**
 * An upright capsule that fills a `width` x `height` box: two half circles joined by a straight
 * part. A character's usual shape, because it slides over small bumps. When the box is wider than
 * it is tall the capsule is a circle that fits the height.
 *
 * @example
 * // grd: CapsuleCollider { width: 6  height: 12 }
 */
export class CapsuleCollider extends ColliderBase {
  static {
    fields(this, {
      width: { type: "int", min: 1 },
      height: { type: "int", min: 1 },
      offsetX: { type: "int" },
      offsetY: { type: "int" },
      ...MATERIAL,
    });
  }

  readonly __kind = 2;
  width = 6;
  height = 12;
  offsetX = 0;
  offsetY = 0;

  /** The radius of the two ends. A box wider than it is tall gets a circle that fits its height. */
  private get radius(): number {
    return Math.min(this.width, this.height) / 2;
  }
  /** Half the straight part. Zero when the box is not taller than it is wide (the capsule is a circle). */
  private get half(): number {
    return Math.max(0, this.height / 2 - this.radius);
  }

  __desc(R: Rapier, s: number): ColliderDesc {
    return R.ColliderDesc.capsule(this.half / s, this.radius / s);
  }
  __dim(i: number): number {
    return i === 0 ? this.width : i === 1 ? this.height : i === 2 ? this.offsetX : this.offsetY;
  }
  __cx(): number {
    return this.offsetX + this.width / 2;
  }
  __cy(): number {
    return this.offsetY + this.height / 2;
  }
  __shape(col: RCollider, s: number): void {
    col.setRadius(this.radius / s);
    col.setHalfHeight(this.half / s);
  }
}
