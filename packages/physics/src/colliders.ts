/**
 * The colliders: `BoxCollider`, `CircleCollider` and `CapsuleCollider`. Each is in a file of its own so a
 * game that uses only some of them ships only those.
 */
export { BoxCollider } from "./box-collider";
export { CapsuleCollider } from "./capsule-collider";
export { CircleCollider } from "./circle-collider";
export type { ColliderBase } from "./collider-base";
