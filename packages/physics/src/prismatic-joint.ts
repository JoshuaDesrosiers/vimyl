import { fields } from "./fields";
import { JOINT, JointBase } from "./joint-base";
import type { ImpulseJoint, JointData, PrismaticImpulseJoint, Vector } from "@dimforge/rapier2d-compat";
import type { Rapier } from "./loader";

/**
 * A slider: the bodies move along `axisX, axisY` (a direction in px space) and turn together.
 * `limit` bounds how far this node may be from the target along the axis (positive along the
 * axis) to `minDistance..maxDistance` px, measured from where the two anchors coincide.
 *
 * @example
 * // grd: PrismaticJoint { target: rail  axisX: 0  axisY: 1  limit: true  minDistance: 0  maxDistance: 24 }
 */
export class PrismaticJoint extends JointBase {
  static {
    fields(this, {
      ...JOINT,
      axisX: {},
      axisY: {},
      limit: {},
      minDistance: { tooltip: "Lower limit along the axis, in px" },
      maxDistance: { tooltip: "Upper limit along the axis, in px" },
    });
  }

  axisX = 1;
  axisY = 0;
  limit = false;
  minDistance = -16;
  maxDistance = 16;

  protected readonly structureCount = 3;
  protected data(R: Rapier, a1: Vector, a2: Vector): JointData {
    const len = Math.hypot(this.axisX, this.axisY);
    return R.JointData.prismatic(a1, a2, len > 0 ? { x: this.axisX / len, y: this.axisY / len } : { x: 1, y: 0 });
  }
  protected structure(i: number): number {
    return i === 0 ? this.axisX : i === 1 ? this.axisY : this.limit ? 1 : 0;
  }
  protected live(joint: ImpulseJoint, s: number): void {
    // Rapier measures the target's anchor from this body's; the field measures this node from the target, hence the sign.
    if (this.limit) (joint as PrismaticImpulseJoint).setLimits(-this.maxDistance / s, -this.minDistance / s);
  }
}
