/**
 * `KinematicMover`: slope- and step-aware movement in whole pixels, for platformer characters.
 *
 * Put it on a node with a kinematic `RigidBody` and a collider, and call `move(dx, dy)` with the
 * distance you want to travel this frame. It wraps Rapier's `KinematicCharacterController`:
 * the character slides along walls, climbs slopes up to `maxSlope`, steps over ledges up to
 * `stepHeight` and sticks to the ground over small drops (`snapToGround`).
 *
 * Moves are accumulated in a fractional remainder and applied as whole pixels, and the result is
 * rounded to a whole pixel, so a character never sits between two pixels and never shimmers.
 *
 * Stepping and the slope limit are done here, not by Rapier's own autostep and slope handling:
 * those assume y points up (`setUp` only reaches part of them), and the artboard's y points down.
 * A step rises by the step height, moves forward, drops back onto the ground, and counts only
 * when it got the character over the ledge. A slope steeper than `maxSlope` acts as a wall.
 */
import { Component, type Vec2 } from "@griddle/core";
import type { CharacterCollision, Collider as RCollider, KinematicCharacterController, Vector } from "@dimforge/rapier2d-compat";
import { fields } from "./fields";
import { RigidBody } from "./rigid-body";
import { Scratch2, worldOf, type PhysicsWorld } from "./world";

const DEG = Math.PI / 180;

/**
 * Character mover. Needs a kinematic `RigidBody` and at least one collider on the same node.
 *
 * @example
 * export class Walker extends Component {
 *   private mover!: KinematicMover;
 *   private vy = 0;
 *   start() { this.mover = this.require(KinematicMover); }
 *   update(dt: number) {
 *     this.vy = this.mover.grounded ? 0 : this.vy + 300 * dt;
 *     this.mover.move(input.axis("x") * 48 * dt, this.vy * dt);
 *   }
 * }
 */
export class KinematicMover extends Component {
  static category = "Physics";
  static unique = true;

  static {
    fields(this, {
      snapToGround: { min: 0, tooltip: "Stay on the ground over drops up to this many px" },
      maxSlope: { min: 0, max: 89, tooltip: "Steepest slope the character climbs, in degrees" },
      stepHeight: { min: 0, tooltip: "Highest ledge the character steps onto, in px. 0 turns stepping off." },
      stepWidth: { min: 0, tooltip: "Room needed on top of a ledge to step onto it, in px" },
    });
  }

  snapToGround = 2;
  maxSlope = 50;
  stepHeight = 3;
  stepWidth = 2;

  /** True when the last move ended on the ground. */
  grounded = false;
  /** The whole-pixel distance the last `move` really covered. Reused: copy it if you keep it. */
  readonly moved: Vec2 = { x: 0, y: 0 };

  private ctl: KinematicCharacterController | null = null;
  private ctlWorld: PhysicsWorld | null = null;
  private ax = 0;
  private ay = 0;
  private aSnap = NaN;
  private aSlope = NaN;
  // Scratch vectors and the result of a step attempt, in meters.
  private readonly want: Vector = new Scratch2();
  private readonly got: Vector = new Scratch2();
  private readonly pos: Vector = new Scratch2();
  private stepX = 0;
  private stepY = 0;
  private hit: CharacterCollision | null = null;

  /**
   * Tries to move by `dx, dy` px. Fractions are carried to the next call; the whole-pixel part is
   * checked against the world and the character slides, climbs or stops as needed. Returns the
   * whole-pixel distance it covered.
   *
   * @example
   * mover.move(48 * dt, 0);
   */
  move(dx: number, dy: number): Vec2 {
    this.moved.x = this.moved.y = 0;
    const w = worldOf(this.node.scene);
    const rb = this.node.get(RigidBody);
    if (w === null || rb === null || !rb.__made || rb.__rb === null || rb.__cols.length === 0) return this.moved;
    const col = rb.__cols[0]!.__col;
    if (col === null || dx - dx !== 0 || dy - dy !== 0) return this.moved;
    this.ax += dx;
    this.ay += dy;
    const wx = Math.trunc(this.ax);
    const wy = Math.trunc(this.ay);
    this.ax -= wx;
    this.ay -= wy;
    const ctl = this.controller(w);
    const s = w.settings.scale;
    const n = this.node;
    // Bring the collider to where the node is now (a script may have moved the node since the last step).
    if (n.x !== rb.__lx || n.y !== rb.__ly) {
      rb.__place(w);
      w.world.propagateModifiedBodyPositionsToColliders();
    }
    // Even a move of zero asks the world: it snaps the character down to the ground and reports `grounded`.
    this.want.x = wx / s;
    this.want.y = wy / s;
    ctl.computeColliderMovement(col, this.want, undefined, col.collisionGroups());
    ctl.computedMovement(this.got);
    let mx = this.got.x;
    let my = this.got.y;
    let grounded = ctl.computedGrounded();
    // Climbing a slope steeper than `maxSlope`? Then it is a wall: move sideways and down separately, without sliding up it.
    if (my < -1e-4 && wy >= 0 && this.steepSlope(w, ctl)) {
      ctl.setSlideEnabled(false);
      this.want.y = 0;
      ctl.computeColliderMovement(col, this.want, undefined, col.collisionGroups());
      ctl.computedMovement(this.got);
      mx = this.got.x;
      this.want.x = 0;
      this.want.y = wy / s;
      ctl.computeColliderMovement(col, this.want, undefined, col.collisionGroups());
      ctl.computedMovement(this.got);
      my = this.got.y;
      grounded = ctl.computedGrounded();
      ctl.setSlideEnabled(true);
    }
    // Blocked going sideways while walking (not jumping): try to step onto the obstacle.
    if (this.stepHeight > 0 && wx !== 0 && wy >= 0 && Math.abs(mx) < Math.abs(wx / s) - 1e-4 && this.tryStep(w, ctl, rb, col, wx / s)) {
      mx = this.stepX;
      my = this.stepY;
      grounded = true;
    }
    w.locate(n);
    const x0 = w.wx;
    const y0 = w.wy;
    const x1 = Math.round(x0 + mx * s);
    const y1 = Math.round(y0 + my * s);
    this.moved.x = x1 - x0;
    this.moved.y = y1 - y0;
    n.x = n.x + this.moved.x;
    n.y = n.y + this.moved.y;
    rb.__place(w);
    w.world.propagateModifiedBodyPositionsToColliders();
    this.grounded = rb.__mg = grounded;
    return this.moved;
  }

  /** True when the last computed movement touched a surface that leans more than `maxSlope` from flat, but is not a wall or a ceiling. */
  private steepSlope(w: PhysicsWorld, ctl: KinematicCharacterController): boolean {
    const hit = (this.hit ??= new w.rapier.CharacterCollision());
    const limit = Math.cos(this.maxSlope * DEG);
    for (let i = 0, n = ctl.numComputedCollisions(); i < n; i++) {
      if (ctl.computedCollision(i, hit) === null) continue;
      // The obstacle's outward normal against "up" (-y): 1 is flat ground, 0 a wall, below 0 a ceiling.
      const flat = -hit.normal1.y;
      if (flat > 0.05 && flat < limit - 1e-4) return true;
    }
    return false;
  }

  /**
   * One attempt to climb a ledge: up by `stepHeight`, forward, back down. On success the movement
   * that gets the character onto the ledge is in `stepX, stepY` (meters) and the body is back where it started.
   */
  private tryStep(w: PhysicsWorld, ctl: KinematicCharacterController, rb: RigidBody, col: RCollider, wxm: number): boolean {
    const s = w.settings.scale;
    const body = rb.__rb!;
    w.locate(this.node);
    const x0 = w.wx / s;
    const y0 = w.wy / s;
    const h = this.stepHeight / s;
    const sign = wxm < 0 ? -1 : 1;
    const groups = col.collisionGroups();
    const put = (x: number, y: number): void => {
      this.pos.x = x;
      this.pos.y = y;
      body.setTranslation(this.pos, true);
      w.world.propagateModifiedBodyPositionsToColliders();
    };
    let ok = false;
    // Up: how far the character can rise (a low ceiling shortens the step).
    this.want.x = 0;
    this.want.y = -h;
    ctl.computeColliderMovement(col, this.want, undefined, groups);
    ctl.computedMovement(this.got);
    const up = -this.got.y;
    if (up > 1e-4) {
      put(x0, y0 - up);
      // Forward: at least the room a step needs, and the move asked for.
      const room = Math.max(Math.abs(wxm), this.stepWidth / s);
      this.want.x = sign * room;
      this.want.y = 0;
      ctl.computeColliderMovement(col, this.want, undefined, groups);
      ctl.computedMovement(this.got);
      const fx = this.got.x;
      if (Math.abs(fx) >= Math.min(room, this.stepWidth / s) - 1e-4) {
        const advance = sign * Math.min(Math.abs(fx), Math.abs(wxm));
        put(x0 + advance, y0 - up);
        // Down: back onto the ledge's top.
        this.want.x = 0;
        this.want.y = up + h;
        ctl.computeColliderMovement(col, this.want, undefined, groups);
        ctl.computedMovement(this.got);
        const down = this.got.y;
        const rise = down - up;
        // It counts when the character ends higher than it began and is standing on something.
        if (rise < -1e-4 && ctl.computedGrounded()) {
          this.stepX = advance;
          this.stepY = rise;
          ok = true;
        }
      }
    }
    put(x0, y0);
    return ok;
  }

  /** The Rapier controller, created on first use and configured from the fields (again when they change). */
  private controller(w: PhysicsWorld): KinematicCharacterController {
    let ctl = this.ctl;
    if (ctl === null || this.ctlWorld !== w) {
      // A skin of a quarter pixel: rounding to whole pixels then lands flush against a wall.
      ctl = this.ctl = w.world.createCharacterController(0.25 / w.settings.scale);
      this.ctlWorld = w;
      // The artboard's y axis points down, so "up" is -y (Rapier assumes +y).
      ctl.setUp({ x: 0, y: -1 });
      ctl.setApplyImpulsesToDynamicBodies(true);
      ctl.disableAutostep();
      this.aSnap = this.aSlope = NaN;
    }
    const s = w.settings.scale;
    if (this.snapToGround !== this.aSnap) {
      this.aSnap = this.snapToGround;
      if (this.snapToGround > 0) ctl.enableSnapToGround(this.snapToGround / s);
      else ctl.disableSnapToGround();
    }
    if (this.maxSlope !== this.aSlope) {
      this.aSlope = this.maxSlope;
      ctl.setMaxSlopeClimbAngle(this.maxSlope * DEG);
    }
    return ctl;
  }

  onDestroy(): void {
    const w = this.ctlWorld;
    if (this.ctl !== null && w !== null && worldOf(this.node.scene) === w) w.world.removeCharacterController(this.ctl);
    this.ctl = null;
    this.ctlWorld = null;
  }
}
