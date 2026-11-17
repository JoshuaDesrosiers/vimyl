/**
 * The base of every component that owns Rapier objects (bodies, colliders, joints), and the
 * dense list the world keeps them in.
 *
 * A part tells the world when it becomes active, inactive or destroyed. The world creates the
 * Rapier objects at the start of its next step (bodies first, then colliders, then joints), so
 * the order of components on a node does not matter.
 */
import { Component } from "@griddle/core";
import { worldOf, type PhysicsWorld } from "./world";

/** What a part is. The world tells them apart with it instead of `instanceof`, which keeps the module graph one-directional. */
export const PK = { body: 1, collider: 2, joint: 3 } as const;

/** A list with O(1) add and remove (swap with the last item), and no allocation once it has grown. */
export class Dense<T extends { __aidx: number }> {
  readonly items: T[] = [];

  add(t: T): void {
    t.__aidx = this.items.length;
    this.items.push(t);
  }

  remove(t: T): void {
    const i = t.__aidx;
    if (i < 0 || this.items[i] !== t) return;
    const last = this.items.pop()!;
    if (last !== t) {
      this.items[i] = last;
      last.__aidx = i;
    }
    t.__aidx = -1;
  }
}

/**
 * Lifecycle shared by `RigidBody`, the colliders and the joints. Not exported from the package:
 * it is not a component a scene can contain.
 */
export abstract class PhysicsPart extends Component {
  /** One of {@link PK}. */
  abstract readonly __pk: number;
  /** @internal The world this part is registered with. */
  __world: PhysicsWorld | null = null;
  /** @internal Its Rapier objects exist (they may be disabled). */
  __made = false;
  /** @internal Waiting in the world's creation queue. */
  __wq = false;
  /** @internal Index in the list of active parts of its kind. */
  __aidx = -1;

  /** @internal Creates the Rapier objects. Returns false when they cannot be made yet (the world retries next step). */
  abstract __make(w: PhysicsWorld): boolean;
  /** @internal Re-enables the Rapier objects of a part that was disabled. */
  abstract __resume(w: PhysicsWorld): void;
  /** @internal Disables the Rapier objects without removing them. */
  abstract __suspend(w: PhysicsWorld): void;
  /** @internal Removes the Rapier objects. */
  abstract __drop(w: PhysicsWorld): void;
  /** @internal Forgets the Rapier objects without calling Rapier (the world was freed). */
  abstract __forget(): void;
  /** @internal Per-step work of a part: applies edited fields. */
  abstract __sync(w: PhysicsWorld): void;
  /** @internal True when this joint is attached to the given body. */
  __uses(_rb: object): boolean {
    return false;
  }

  onEnable(): void {
    const w = worldOf(this.node.scene);
    if (w !== null) w.enable(this);
  }

  onDisable(): void {
    if (this.__world !== null) this.__world.disable(this);
  }

  onDestroy(): void {
    if (this.__world !== null) this.__world.destroy(this);
  }
}
