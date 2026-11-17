import { fields } from "./fields";
import { JOINT, JointBase } from "./joint-base";
import type { ImpulseJoint, JointData, RevoluteImpulseJoint, Vector } from "@dimforge/rapier2d-compat";
import type { Rapier } from "./loader";

const DEG = Math.PI / 180;

/**
 * A hinge: the anchors stay together and the bodies turn around them. `limit` bounds the angle
 * to `minAngle..maxAngle` degrees; a `motorForce` above 0 turns the hinge at `motorSpeed` degrees per second.
 *
 * @example
 * // grd: RevoluteJoint { target: arm  limit: true  minAngle: -30  maxAngle: 30 }
 */
export class RevoluteJoint extends JointBase {
  static {
    fields(this, {
      ...JOINT,
      limit: {},
      minAngle: { tooltip: "Lower angle limit in degrees" },
      maxAngle: { tooltip: "Upper angle limit in degrees" },
      motorSpeed: { tooltip: "Target speed in degrees per second" },
      motorForce: { min: 0, tooltip: "Strongest torque the motor may use. 0 turns the motor off." },
    });
  }

  limit = false;
  minAngle = -45;
  maxAngle = 45;
  motorSpeed = 0;
  motorForce = 0;

  protected readonly structureCount = 1;
  protected data(R: Rapier, a1: Vector, a2: Vector): JointData {
    return R.JointData.revolute(a1, a2);
  }
  protected structure(): number {
    return this.limit ? 1 : 0;
  }
  protected live(joint: ImpulseJoint): void {
    const j = joint as RevoluteImpulseJoint;
    if (this.limit) j.setLimits(this.minAngle * DEG, this.maxAngle * DEG);
    j.setMotorMaxForce(this.motorForce);
    // The damping factor decides how fast the motor reaches its target speed: about 30 ms here.
    if (this.motorForce > 0) j.configureMotorVelocity(this.motorSpeed * DEG, 30);
  }
}
