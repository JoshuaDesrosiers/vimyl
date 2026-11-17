/**
 * `RigidBody`: a node that Rapier moves (dynamic), that the node moves (kinematic), or that never
 * moves (fixed).
 *
 * Scripts see pixels and seconds: `velocity` is px/s, `applyImpulse` is a velocity change in px/s,
 * `applyForce` an acceleration in px/s² for the next step. The adapter converts to meters at the
 * boundary only (`world.settings.scale`, default 16 px = 1 m).
 */
import { NF, type PhysicsBody, type Vec2 } from "@griddle/core";
import type { RigidBody as RRigidBody } from "@dimforge/rapier2d-compat";
import type { ColliderBase } from "./collider-base";
import { fields } from "./fields";
import { PK, PhysicsPart } from "./parts";
import type { PhysicsWorld } from "./world";

/** The values of the `body` field. */
export const BODY_TYPES = ["dynamic", "kinematic", "fixed"] as const;

function typeIndex(name: string): number {
  return name === "kinematic" ? 1 : name === "fixed" ? 2 : 0;
}

/**
 * The `velocity` object of a body. Writing `x` or `y` marks the body so the new velocity goes into
 * Rapier at the next step; the step writes Rapier's result back without marking it.
 */
class VelocityView implements Vec2 {
  /** @internal px/s, as of the last step or the last write. */
  _x = 0;
  _y = 0;

  constructor(private readonly owner: RigidBody) {}

  get x(): number {
    return this._x;
  }
  set x(v: number) {
    // `v - v` is 0 for every finite number and NaN otherwise: a bad write never reaches the solver.
    if (v !== this._x && v - v === 0) {
      this._x = v;
      this.owner.__vdirty = true;
    }
  }
  get y(): number {
    return this._y;
  }
  set y(v: number) {
    if (v !== this._y && v - v === 0) {
      this._y = v;
      this.owner.__vdirty = true;
    }
  }
}

/**
 * Rigid body component. Add colliders (`BoxCollider`, `CircleCollider`, `CapsuleCollider`) on the same node, or on its children.
 *
 * @example
 * export class Hopper extends Component {
 *   private body!: RigidBody;
 *   start() { this.body = this.require(RigidBody); }
 *   update() { if (this.body.grounded) this.body.velocity.y = -120; }
 * }
 */
export class RigidBody extends PhysicsPart implements PhysicsBody {
  static category = "Physics";
  static unique = true;
  readonly __pk = PK.body;

  static {
    fields(this, {
      body: { type: "enum", options: BODY_TYPES },
      gravityScale: { step: 0.1 },
      linearDamping: { min: 0, step: 0.1 },
      angularDamping: { min: 0, step: 0.1 },
      lockRotation: {},
      ccd: {},
      mass: { min: 0, tooltip: "Total mass in kg; 0 uses the collider densities" },
      groundMask: { type: "list", of: "text", tooltip: "Layers that count as ground; empty means all" },
    });
  }

  /** `dynamic` is moved by physics, `kinematic` follows its node, `fixed` never moves. */
  body = "dynamic";
  gravityScale = 1;
  linearDamping = 0;
  angularDamping = 0;
  lockRotation = true;
  ccd = false;
  mass = 0;
  groundMask: string[] = [];

  /** Velocity in px/s. Writing it moves the body on the next step. Reading it gives the result of the last step. */
  readonly velocity: Vec2 = new VelocityView(this);

  /** @internal Rapier body. */
  __rb: RRigidBody | null = null;
  /** @internal 0 dynamic, 1 kinematic, 2 fixed. */
  __type = 0;
  /** @internal Colliders attached to this body. */
  __cols: ColliderBase[] = [];
  /** @internal A script wrote `velocity` or called `applyImpulse` since the last step. */
  __vdirty = false;
  /** @internal Acceleration (px/s²) to add at the next step. */
  __fx = 0;
  __fy = 0;
  /** @internal The node's local position as of the last sync, to tell script moves from physics moves. */
  __lx = 0;
  __ly = 0;
  /** @internal The body was asleep at the last read, so its position needs no reading. */
  __asleep = false;
  /** @internal Set by `KinematicMover`. */
  __mg = false;
  /** @internal Field values as applied to Rapier, to find edits. */
  __aBody = "dynamic";
  __aGs = 1;
  __aLd = 0;
  __aAd = 0;
  __aLock = true;
  __aCcd = false;
  __aMass = 0;

  private get v(): VelocityView {
    return this.velocity as VelocityView;
  }

  /** True while the body stands on something: a contact whose normal points up, against a layer in `groundMask`. */
  get grounded(): boolean {
    const w = this.__world;
    if (this.__type === 1) return this.__mg;
    return w !== null && this.__made ? w.groundedOf(this) : false;
  }

  /** Rotation in radians (0 while `lockRotation` is on). */
  get rotation(): number {
    return this.__rb === null ? 0 : this.__rb.rotation();
  }

  /**
   * Adds an instantaneous velocity change in px/s, whatever the body's mass.
   *
   * @example
   * body.applyImpulse({ x: 50, y: -60 });
   */
  applyImpulse(impulse: Vec2): void {
    this.v.x += impulse.x;
    this.v.y += impulse.y;
  }

  /**
   * Accelerates the body by `force` px/s² for the next physics step. Call it every frame to keep pushing.
   *
   * @example
   * body.applyForce({ x: 0, y: -400 });
   */
  applyForce(force: Vec2): void {
    if (force.x - force.x === 0) this.__fx += force.x;
    if (force.y - force.y === 0) this.__fy += force.y;
  }

  /**
   * Puts the body at `x, y` (node coordinates, px) right away and keeps its velocity.
   *
   * @example
   * body.teleport(10, 42);
   */
  teleport(x: number, y: number): void {
    this.node.x = x;
    this.node.y = y;
    if (this.__world !== null && this.__made) this.__place(this.__world);
  }

  // ------------------------------------------------------------------ world protocol

  __make(w: PhysicsWorld): boolean {
    const R = w.rapier;
    const s = w.settings.scale;
    const n = this.node;
    this.__type = typeIndex(this.body);
    const desc = (this.__type === 0 ? R.RigidBodyDesc.dynamic() : this.__type === 1 ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed())
      .setTranslation(n.worldX / s, n.worldY / s)
      .setGravityScale(this.gravityScale)
      .setLinearDamping(this.linearDamping)
      .setAngularDamping(this.angularDamping)
      .setCcdEnabled(this.ccd)
      .setLinvel(this.v._x / s, this.v._y / s);
    if (this.lockRotation) desc.lockRotations();
    this.__rb = w.world.createRigidBody(desc);
    this.__remember();
    return true;
  }

  /** Records the applied field values and the node position the body starts from. */
  private __remember(): void {
    const n = this.node;
    this.__aBody = this.body;
    this.__aGs = this.gravityScale;
    this.__aLd = this.linearDamping;
    this.__aAd = this.angularDamping;
    this.__aLock = this.lockRotation;
    this.__aCcd = this.ccd;
    this.__aMass = 0;
    this.__lx = n.x;
    this.__ly = n.y;
    this.__asleep = false;
    this.__vdirty = false;
    this.__fx = this.__fy = 0;
  }

  __resume(w: PhysicsWorld): void {
    const b = this.__rb!;
    b.setEnabled(true);
    this.v._x = this.v._y = 0;
    this.__remember();
    this.__sync(w);
    this.__place(w);
    w.lv[0] = w.lv[1] = 0;
    w.setLinvel(b);
  }

  __suspend(): void {
    this.__rb!.setEnabled(false);
  }

  __drop(w: PhysicsWorld): void {
    if (this.__rb !== null) w.world.removeRigidBody(this.__rb);
    this.__forget();
  }

  __forget(): void {
    this.__rb = null;
    this.__cols.length = 0;
  }

  /** Moves the body to the node's position: now, whatever its type. */
  __place(w: PhysicsWorld): void {
    const b = this.__rb!;
    const s = w.settings.scale;
    const n = this.node;
    w.locate(n);
    w.tv.x = w.wx / s;
    w.tv.y = w.wy / s;
    b.setTranslation(w.tv, true);
    if (this.__type === 1) b.setNextKinematicTranslation(w.tv);
    this.__lx = n.x;
    this.__ly = n.y;
  }

  /** Applies edited fields to the live Rapier body. */
  __sync(w: PhysicsWorld): void {
    const b = this.__rb!;
    if (this.body !== this.__aBody) {
      this.__aBody = this.body;
      const t = typeIndex(this.body);
      if (t !== this.__type) {
        this.__type = t;
        const T = w.rapier.RigidBodyType;
        b.setBodyType(t === 0 ? T.Dynamic : t === 1 ? T.KinematicPositionBased : T.Fixed, true);
      }
    }
    if (this.gravityScale !== this.__aGs) b.setGravityScale((this.__aGs = this.gravityScale), true);
    if (this.linearDamping !== this.__aLd) b.setLinearDamping((this.__aLd = this.linearDamping));
    if (this.angularDamping !== this.__aAd) b.setAngularDamping((this.__aAd = this.angularDamping));
    if (this.lockRotation !== this.__aLock) b.lockRotations((this.__aLock = this.lockRotation), true);
    if (this.ccd !== this.__aCcd) b.enableCcd((this.__aCcd = this.ccd));
    if (this.mass !== this.__aMass) w.refreshMass(this);
  }

  /** Before a step: edited fields, script moves, forces and velocity writes go into Rapier. */
  __push(w: PhysicsWorld, dt: number): void {
    this.__sync(w);
    const b = this.__rb!;
    const sc = w.scene;
    const n = this.node;
    const slot = n.slot;
    const v = this.v;
    if (sc.px[slot] !== this.__lx || sc.py[slot] !== this.__ly) {
      // A script moved the node: the body follows.
      const s = w.settings.scale;
      w.locate(n);
      w.tv.x = w.wx / s;
      w.tv.y = w.wy / s;
      if (this.__type === 1) b.setNextKinematicTranslation(w.tv);
      else b.setTranslation(w.tv, true);
      this.__lx = sc.px[slot]!;
      this.__ly = sc.py[slot]!;
      this.__asleep = false;
    }
    if (this.__type !== 0) {
      this.__vdirty = false;
      this.__fx = this.__fy = 0;
      return;
    }
    if (this.__fx !== 0 || this.__fy !== 0) {
      v._x += this.__fx * dt;
      v._y += this.__fy * dt;
      this.__fx = this.__fy = 0;
      this.__vdirty = true;
    }
    if (this.__vdirty) {
      this.__vdirty = false;
      this.__asleep = false;
      w.lv[0] = v._x / w.settings.scale;
      w.lv[1] = v._y / w.settings.scale;
      w.setLinvel(b);
    }
  }

  /** After a step: Rapier's position and velocity go into the node and `velocity`. */
  __pull(w: PhysicsWorld): void {
    if (this.__type !== 0) return;
    const b = this.__rb!;
    if (b.isSleeping()) {
      if (this.__asleep) return;
      this.__asleep = true;
    } else this.__asleep = false;
    const s = w.settings.scale;
    const sc = w.scene;
    const n = this.node;
    const slot = n.slot;
    w.translationOf(b, w.tv);
    let ox = 0;
    let oy = 0;
    for (let p = n.parent; p !== null; p = p.parent) {
      ox += sc.px[p.slot]!;
      oy += sc.py[p.slot]!;
    }
    sc.px[slot] = w.tv.x * s - ox;
    sc.py[slot] = w.tv.y * s - oy;
    sc.flags[slot]! |= NF.dirty;
    this.__lx = sc.px[slot]!;
    this.__ly = sc.py[slot]!;
    b.linvel(w.vv);
    this.v._x = w.vv.x * s;
    this.v._y = w.vv.y * s;
  }
}
