import { fields } from "./fields";
import { JOINT, JointBase } from "./joint-base";
import type { JointData, Vector } from "@dimforge/rapier2d-compat";
import type { Rapier } from "./loader";

/**
 * A rope: the anchors may come closer but never farther apart than `length`. A length of 0 uses
 * the distance between the anchors when the joint is created.
 *
 * @example
 * // grd: RopeJoint { target: anchor  length: 24 }
 */
export class RopeJoint extends JointBase {
  static {
    fields(this, {
      ...JOINT,
      length: { min: 0, tooltip: "Rope length in px. 0 uses the distance between the anchors when the joint is created." },
    });
  }

  length = 0;

  protected readonly structureCount = 1;
  protected data(R: Rapier, a1: Vector, a2: Vector, s: number): JointData {
    let len = this.length / s;
    if (len <= 0) {
      // Measure between the two anchor points as they are now (at least one pixel).
      const n = this.node;
      const t = this.target ?? n;
      const dx = t.worldX + this.targetAnchorX - (n.worldX + this.anchorX);
      const dy = t.worldY + this.targetAnchorY - (n.worldY + this.anchorY);
      len = Math.max(1, Math.hypot(dx, dy)) / s;
    }
    return R.JointData.rope(len, a1, a2);
  }
  protected structure(): number {
    return this.length;
  }
  protected live(): void {}
}
