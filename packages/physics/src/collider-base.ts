/**
 * What every collider has: the Rapier collider, its follow-the-node bookkeeping and live edits.
 *
 * Colliders are declared in pixels from the node's top-left corner (`offsetX`/`offsetY` move the
 * shape's bounding box), so a collider drawn on a sprite lines up with the sprite's pixels. A
 * collider belongs to the nearest `RigidBody` on its node or an ancestor. Without one it is
 * static: it sits on a fixed body of its own, which follows its node when a script moves it.
 *
 * Each concrete collider (`BoxCollider`, `CircleCollider`, `CapsuleCollider`) lives in its own file and
 * declares its fields in a static block (see `fields.ts`): the shape's first, the material's after,
 * which is the order the inspector shows.
 */
import type { Collider as RCollider, ColliderDesc, RigidBody as RRigidBody } from "@dimforge/rapier2d-compat";
import type { Rapier } from "./loader";
import { PK, PhysicsPart } from "./parts";
import type { RigidBody } from "./rigid-body";
import { DEFAULT_LAYER } from "./settings";
import type { PhysicsWorld } from "./world";

export abstract class ColliderBase extends PhysicsPart {
  static category = "Physics";
  readonly __pk = PK.collider;

  restitution = 0;
  friction = 0.5;
  density = 1;
  sensor = false;
  layer = DEFAULT_LAYER;
  mask: string[] = [];

  /** @internal Rapier collider. */
  __col: RCollider | null = null;
  /** @internal The rigid body it is attached to, or null when it sits on an anchor. */
  __owner: RigidBody | null = null;
  /** @internal The fixed body of a collider without a rigid body. */
  __anchor: RRigidBody | null = null;
  /** @internal 0: shares its body's node. 1: anchored, follows its own node. 2: on a child of the body's node. */
  __track = 0;
  /** @internal Colliders this one stands on right now: contacts whose normal pointed up when they started. */
  readonly __under: ColliderBase[] = [];
  /** @internal Last position tracked, in px (see `__track`). `NaN` forces an update. */
  __rx = NaN;
  __ry = NaN;
  /** @internal Shape dimensions as applied (see `__dim`). */
  __a0 = NaN;
  __a1 = NaN;
  __a2 = NaN;
  __a3 = NaN;
  /** @internal Material as applied. */
  __aRest = 0;
  __aFric = 0;
  __aDens = 0;
  __aSensor = false;
  __aLayer = "";
  readonly __aMask: string[] = [];

  /** The Rapier shape, centered on the origin. */
  abstract __desc(R: Rapier, s: number): ColliderDesc;
  /** Shape dimension `i` (0 to 3) in px; a change means the shape or its position must be updated. */
  abstract __dim(i: number): number;
  /** Center of the shape from the node's top-left corner, in px. */
  abstract __cx(): number;
  abstract __cy(): number;
  /** The shape's kind, for drawing it: 0 box (width, height), 1 circle (radius), 2 capsule (width, height). */
  abstract readonly __kind: number;
  /** Updates the live shape. */
  abstract __shape(col: RCollider, s: number): void;

  __make(w: PhysicsWorld): boolean {
    const R = w.rapier;
    const s = w.settings.scale;
    const n = this.node;
    const owner = w.ownerOf(n);
    let parent: RRigidBody;
    // Where the node is, and where its body is: the shape's center is measured from the body.
    w.locate(n);
    const nx = w.wx;
    const ny = w.wy;
    let ox = 0;
    let oy = 0;
    this.__owner = owner;
    if (owner !== null) {
      parent = owner.__rb!;
      this.__track = owner.node === n ? 0 : 2;
      w.locate(owner.node);
      ox = nx - w.wx;
      oy = ny - w.wy;
    } else {
      parent = this.__anchor = w.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(nx / s, ny / s));
      this.__track = 1;
    }
    this.__rx = this.__ry = NaN;
    const desc = this.__desc(R, s)
      .setTranslation((ox + this.__cx()) / s, (oy + this.__cy()) / s)
      .setSensor(this.sensor)
      .setRestitution(this.restitution)
      // The bouncier of two surfaces decides, so a gem with restitution 0.55 bounces on a floor with 0.
      .setRestitutionCombineRule(R.CoefficientCombineRule.Max)
      .setFriction(this.friction)
      .setDensity(this.density)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS)
      .setActiveCollisionTypes(this.sensor ? R.ActiveCollisionTypes.ALL : R.ActiveCollisionTypes.DEFAULT)
      .setCollisionGroups(w.groups(this.layer, this.mask, n, this.__info.name));
    const col = w.world.createCollider(desc, parent);
    this.__col = col;
    w.byHandle.set(col.handle, this);
    this.record();
    if (owner !== null) {
      owner.__cols.push(this);
      if (owner.mass > 0) w.refreshMass(owner);
    }
    return true;
  }

  /** Remembers the applied values so the next `__sync` only touches what changed. */
  private record(): void {
    this.__a0 = this.__dim(0);
    this.__a1 = this.__dim(1);
    this.__a2 = this.__dim(2);
    this.__a3 = this.__dim(3);
    this.__aRest = this.restitution;
    this.__aFric = this.friction;
    this.__aDens = this.density;
    this.__aSensor = this.sensor;
    this.__aLayer = this.layer;
    this.copyMask();
  }

  /** Remembers the layer mask as applied. */
  private copyMask(): void {
    this.__aMask.length = 0;
    for (let i = 0; i < this.mask.length; i++) this.__aMask.push(this.mask[i]!);
  }

  __resume(w: PhysicsWorld): void {
    this.__col!.setEnabled(true);
    // Whatever changed while it was off differs from the values applied, and the sync finds it.
    this.__sync(w);
  }

  __suspend(): void {
    this.__col!.setEnabled(false);
  }

  __drop(w: PhysicsWorld): void {
    const col = this.__col;
    if (col !== null) {
      w.retire(col.handle);
      w.world.removeCollider(col, true);
    }
    if (this.__anchor !== null) w.world.removeRigidBody(this.__anchor);
    const owner = this.__owner;
    this.__forget();
    if (owner !== null) {
      const i = owner.__cols.indexOf(this);
      if (i >= 0) owner.__cols.splice(i, 1);
      if (owner.__made && owner.mass > 0) w.refreshMass(owner);
    }
  }

  /** @internal A contact with `other` ended. */
  __stopUnder(other: ColliderBase): void {
    const u = this.__under;
    const i = u.indexOf(other);
    if (i < 0) return;
    u[i] = u[u.length - 1]!;
    u.pop();
  }

  __forget(): void {
    this.__under.length = 0;
    this.__col = null;
    this.__anchor = null;
    this.__owner = null;
  }

  /** Applies edited fields and follows node moves. */
  __sync(w: PhysicsWorld): void {
    const col = this.__col!;
    const s = w.settings.scale;
    const n = this.node;
    const owner = this.__owner;
    let place = false;
    if (this.__track === 1) {
      w.locate(n);
      const wx = w.wx;
      const wy = w.wy;
      if (wx !== this.__rx || wy !== this.__ry) {
        this.__rx = wx;
        this.__ry = wy;
        w.tv.x = wx / s;
        w.tv.y = wy / s;
        this.__anchor!.setTranslation(w.tv, true);
      }
    } else if (this.__track === 2) {
      w.locate(n);
      const nx = w.wx;
      const ny = w.wy;
      w.locate(owner!.node);
      const rx = nx - w.wx;
      const ry = ny - w.wy;
      if (rx !== this.__rx || ry !== this.__ry) {
        this.__rx = rx;
        this.__ry = ry;
        place = true;
      }
    }
    const d0 = this.__dim(0);
    const d1 = this.__dim(1);
    const d2 = this.__dim(2);
    const d3 = this.__dim(3);
    if (d0 !== this.__a0 || d1 !== this.__a1) {
      this.__a0 = d0;
      this.__a1 = d1;
      this.__shape(col, s);
      if (owner !== null && owner.mass > 0) w.refreshMass(owner);
      place = true;
    }
    if (d2 !== this.__a2 || d3 !== this.__a3) {
      this.__a2 = d2;
      this.__a3 = d3;
      place = true;
    }
    if (place) {
      const ox = this.__track === 2 ? this.__rx : 0;
      const oy = this.__track === 2 ? this.__ry : 0;
      w.tv.x = (ox + this.__cx()) / s;
      w.tv.y = (oy + this.__cy()) / s;
      col.setTranslationWrtParent(w.tv);
    }
    if (this.restitution !== this.__aRest) col.setRestitution((this.__aRest = this.restitution));
    if (this.friction !== this.__aFric) col.setFriction((this.__aFric = this.friction));
    if (this.density !== this.__aDens) {
      this.__aDens = this.density;
      if (owner !== null && owner.mass > 0) w.refreshMass(owner);
      else col.setDensity(this.density);
    }
    if (this.sensor !== this.__aSensor) {
      this.__aSensor = this.sensor;
      col.setSensor(this.sensor);
      col.setActiveCollisionTypes(this.sensor ? w.rapier.ActiveCollisionTypes.ALL : w.rapier.ActiveCollisionTypes.DEFAULT);
    }
    if (this.layer !== this.__aLayer || !this.sameMask()) {
      this.__aLayer = this.layer;
      this.copyMask();
      col.setCollisionGroups(w.groups(this.layer, this.mask, n, this.__info.name));
    }
  }

  private sameMask(): boolean {
    const a = this.mask;
    const b = this.__aMask;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
}

/** The fields every collider shares, declared after its own. */
export const MATERIAL = {
  restitution: { min: 0, step: 0.05 },
  friction: { min: 0, step: 0.05 },
  density: { min: 0, step: 0.1 },
  sensor: {},
  layer: { tooltip: "Collision layer" },
  mask: { type: "list", of: "text", tooltip: "Layers it collides with; empty means all" },
} as const;
