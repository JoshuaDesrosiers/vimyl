/**
 * The joints: `FixedJoint`, `RevoluteJoint`, `PrismaticJoint` and `RopeJoint`. Each is in a file of its own so a
 * game that uses only some of them ships only those. See `joint-base.ts` for what they share.
 */
export { FixedJoint } from "./fixed-joint";
export { PrismaticJoint } from "./prismatic-joint";
export { RevoluteJoint } from "./revolute-joint";
export { RopeJoint } from "./rope-joint";
export type { JointBase } from "./joint-base";
