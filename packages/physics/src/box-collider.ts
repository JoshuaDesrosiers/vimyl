/** `BoxCollider`: a rectangle. */
import type { Collider as RCollider, ColliderDesc } from "@dimforge/rapier2d-compat";
import { ColliderBase, MATERIAL } from "./collider-base";
import { fields } from "./fields";
import type { Rapier } from "./loader";

/**
 * A rectangle. `width` and `height` are in px; `offsetX`/`offsetY` place its top-left corner
 * relative to the node's.
 *
 * @example
 * // grd: BoxCollider { width: 10  height: 11  offsetX: 1  offsetY: 1 }
 */
export class BoxCollider extends ColliderBase {
  static {
    fields(this, {
      width: { type: "int", min: 1 },
      height: { type: "int", min: 1 },
      offsetX: { type: "int" },
      offsetY: { type: "int" },
      ...MATERIAL,
    });
  }

  readonly __kind = 0;
  width = 8;
  height = 8;
  offsetX = 0;
  offsetY = 0;

  __desc(R: Rapier, s: number): ColliderDesc {
    return R.ColliderDesc.cuboid(this.width / 2 / s, this.height / 2 / s);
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
    col.setHalfExtents({ x: this.width / 2 / s, y: this.height / 2 / s });
  }
}
