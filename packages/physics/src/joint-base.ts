/**
 * Joints: `FixedJoint`, `RevoluteJoint`, `PrismaticJoint` and `RopeJoint`.
 *
 * A joint sits on a node that has a `RigidBody` (on the node or an ancestor) and ties it to the
 * rigid body of another node, named by its `target` field. An empty `target` ties the body to
 * the world: a fixed point `targetAnchorX, targetAnchorY` px from the node's origin, measured
 * when the joint is created. Anchors are in px from each node's top-left corner.
 *
 * Changing an anchor, the target or a structural field (`limit`, `axis`, `length`) while playing
 * rebuilds that one joint. Angle and distance limits and the motor update in place.
 */
import type { SceneNode } from "@griddle/core";
import type { ImpulseJoint, JointData, RigidBody as RRigidBody, Vector } from "@dimforge/rapier2d-compat";
import type { Rapier } from "./loader";
import { PK, PhysicsPart } from "./parts";
import type { RigidBody } from "./rigid-body";
import type { PhysicsWorld } from "./world";

/** What every joint has: the other node and the two anchor points. Not exported from the package. */
export abstract class JointBase extends PhysicsPart {
  static category = "Physics";
  readonly __pk = PK.joint;

  target: SceneNode | null = null;
  anchorX = 0;
  anchorY = 0;
  targetAnchorX = 0;
  targetAnchorY = 0;
  collideConnected = false;

  /** @internal The Rapier joint. */
  __joint: ImpulseJoint | null = null;
  __b1: RigidBody | null = null;
  __b2: RigidBody | null = null;
  /** @internal The fixed body a world-anchored joint hangs from. */
  __fixed: RRigidBody | null = null;
  private __at: SceneNode | null = null;
  private readonly __sa: number[] = [];

  /** The Rapier joint description for these two local anchors (in meters). */
  protected abstract data(R: Rapier, a1: Vector, a2: Vector, s: number): JointData;
  /** Values whose change needs a new joint (besides the target and the anchors). */
  protected abstract structure(i: number): number;
  protected abstract readonly structureCount: number;
  /** Applies the fields that Rapier can change on a live joint. */
  protected abstract live(joint: ImpulseJoint, s: number): void;

  __uses(rb: object): boolean {
    return this.__b1 === rb || this.__b2 === rb;
  }

  __make(w: PhysicsWorld): boolean {
    const n = this.node;
    const s = w.settings.scale;
    const b1 = w.ownerOf(n);
    if (b1 === null) {
      const message = `\`${this.__info.name}\` on \`${n.id}\` needs a RigidBody on its node or a parent`;
      w.warnOnce(message, "physics/joint-body", message, n, this.__info.name, "add a RigidBody");
      return false;
    }
    const t = this.target;
    let rb2: RRigidBody;
    let a2x: number;
    let a2y: number;
    let b2: RigidBody | null = null;
    if (t !== null && t !== undefined) {
      b2 = w.ownerOf(t);
      if (b2 === null) {
        const message = `\`${this.__info.name}\` on \`${n.id}\` targets \`${t.id}\`, which has no RigidBody`;
        w.warnOnce(message, "physics/joint-body", message, n, this.__info.name, "add a RigidBody to the target, or leave `target` empty to hang the joint from the world");
        return false;
      }
      rb2 = b2.__rb!;
      a2x = t.worldX - b2.node.worldX + this.targetAnchorX;
      a2y = t.worldY - b2.node.worldY + this.targetAnchorY;
    } else {
      const R = w.rapier;
      this.__fixed = rb2 = w.world.createRigidBody(
        R.RigidBodyDesc.fixed().setTranslation((n.worldX + this.targetAnchorX) / s, (n.worldY + this.targetAnchorY) / s),
      );
      a2x = a2y = 0;
    }
    const a1 = { x: (n.worldX - b1.node.worldX + this.anchorX) / s, y: (n.worldY - b1.node.worldY + this.anchorY) / s };
    const a2 = { x: a2x / s, y: a2y / s };
    const joint = w.world.createImpulseJoint(this.data(w.rapier, a1, a2, s), b1.__rb!, rb2, true);
    joint.setContactsEnabled(this.collideConnected);
    this.__joint = joint;
    this.__b1 = b1;
    this.__b2 = b2;
    this.__at = t ?? null;
    this.record();
    this.live(joint, s);
    return true;
  }

  private record(): void {
    const sa = this.__sa;
    sa.length = 0;
    sa.push(this.anchorX, this.anchorY, this.targetAnchorX, this.targetAnchorY, this.collideConnected ? 1 : 0);
    for (let i = 0; i < this.structureCount; i++) sa.push(this.structure(i));
  }

  private changed(): boolean {
    if ((this.target ?? null) !== this.__at) return true;
    const sa = this.__sa;
    if (this.anchorX !== sa[0] || this.anchorY !== sa[1] || this.targetAnchorX !== sa[2] || this.targetAnchorY !== sa[3]) return true;
    if ((this.collideConnected ? 1 : 0) !== sa[4]) return true;
    for (let i = 0; i < this.structureCount; i++) if (this.structure(i) !== sa[5 + i]) return true;
    return false;
  }

  __sync(w: PhysicsWorld): void {
    if (this.changed()) w.remake(this);
    else this.live(this.__joint!, w.settings.scale);
  }

  __resume(): void {}
  __suspend(): void {}

  __drop(w: PhysicsWorld): void {
    const j = this.__joint;
    if (j !== null && j.isValid()) w.world.removeImpulseJoint(j, true);
    if (this.__fixed !== null) w.world.removeRigidBody(this.__fixed);
    this.__forget();
  }

  __forget(): void {
    this.__joint = null;
    this.__fixed = null;
    this.__b1 = this.__b2 = null;
  }
}

/** The fields every joint has, declared before its own. */
export const JOINT = {
  target: { type: "node", tooltip: "The other node of the joint. Empty anchors the joint to the world." },
  anchorX: {},
  anchorY: {},
  targetAnchorX: {},
  targetAnchorY: {},
  collideConnected: {},
} as const;
