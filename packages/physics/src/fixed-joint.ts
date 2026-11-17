import { fields } from "./fields";
import { JOINT, JointBase } from "./joint-base";
import type { JointData, Vector } from "@dimforge/rapier2d-compat";
import type { Rapier } from "./loader";

/**
 * Welds two bodies together at their anchors.
 *
 * @example
 * // grd: FixedJoint { target: platform  anchorX: 4  targetAnchorX: 4 }
 */
export class FixedJoint extends JointBase {
  static {
    fields(this, { ...JOINT });
  }

  protected readonly structureCount = 0;
  protected data(R: Rapier, a1: Vector, a2: Vector): JointData {
    return R.JointData.fixed(a1, 0, a2, 0);
  }
  protected structure(): number {
    return 0;
  }
  protected live(): void {}
}
