/**
 * The physics world of one scene: a Rapier `World`, the parts (bodies, colliders, joints) that
 * live in it, and the per-tick pipeline.
 *
 * Each fixed tick, `step(dt)` runs:
 *
 * 1. create the Rapier objects of parts that became active (bodies, then colliders, then joints);
 * 2. push script changes in: edited fields, node moves, velocities, impulses;
 * 3. step Rapier (`rate / 60` times per tick) and drain contact events;
 * 4. write the new positions and velocities back into the scene's transform arrays.
 *
 * Physics state is never rounded: nodes get the float position, and the renderer rounds it to a
 * whole pixel when it draws. Nothing here allocates per step: the lists, the scratch vectors and
 * the event closures are created once.
 */
import { COLLISION, type PhysicsBody, type PhysicsStepper, type Scene, type SceneNode } from "@griddle/core";
import { ZERO_SPAN } from "@griddle/lang";
import type { EventQueue as REventQueue, RigidBody as RRigidBody, TempContactManifold, Vector, World as RWorld } from "@dimforge/rapier2d-compat";
import type { ColliderBase } from "./collider-base";
import type { Rapier } from "./loader";
import { Dense, PK, type PhysicsPart } from "./parts";
import type { RigidBody } from "./rigid-body";
import { DEFAULT_LAYER, resolveLayers, type WorldSettings } from "./settings";

/** The body of a collider that has no rigid body: it never moves and has no velocity. Shared, never written. */
/**
 * A reusable `{ x, y }` for calls into Rapier. A class of its own, not an object literal: literals of
 * this shape share one hidden class across the whole program, and a single non-number stored in
 * any of them makes every double stored in all of them allocate.
 */
export class Scratch2 {
  x = 0;
  y = 0;
}

export const STATIC_BODY: PhysicsBody = { velocity: { x: 0, y: 0 }, grounded: false, applyImpulse() {} };

/** The raw vector Rapier's wasm API takes. Reused for velocity writes, which would otherwise allocate a wrapper each. */
interface RawVector {
  x: number;
  y: number;
}
interface RawBodies {
  rbSetLinvel(handle: number, v: RawVector, wake: boolean): void;
  rbTranslation(handle: number, out: Float32Array): void;
}

const worlds = new WeakMap<Scene, PhysicsWorld>();

/**
 * The physics world attached to a scene, or `null` while physics is not loaded or not used.
 *
 * @example
 * const world = worldOf(scene);
 */
export function worldOf(scene: Scene): PhysicsWorld | null {
  return worlds.get(scene) ?? null;
}

/**
 * The Rapier world of a scene.
 *
 * @example
 * const rapier = await ensurePhysics();
 * const world = attachPhysics(scene, rapier);
 */
export class PhysicsWorld implements PhysicsStepper {
  readonly rapier: Rapier;
  readonly world: RWorld;
  readonly scene: Scene;
  /** The current settings. Replaced (not mutated) by `configure`. */
  settings: WorldSettings;
  /** Physics steps run so far. */
  stepCount = 0;

  /** Scratch vectors, reused by every call that reads a vector from Rapier. */
  readonly tv: Vector = new Scratch2();
  readonly vv: Vector = new Scratch2();
  readonly nv: Vector = new Scratch2();
  /** The velocity `setLinvel` writes, in meters per second. A typed array never boxes the doubles stored in it. */
  readonly lv = new Float64Array(2);
  /** Collider handle to the collider component. Entries of removed colliders linger until the next event drain. */
  readonly byHandle = new Map<number, ColliderBase>();

  /** Every part whose Rapier objects exist, active or not. */
  private readonly made: PhysicsPart[] = [];
  /** Active rigid bodies, colliders and joints (read-only: the debug overlay and `stateHash` walk them). */
  readonly bodies = new Dense<RigidBody>();
  readonly colliders = new Dense<ColliderBase>();
  readonly joints = new Dense<PhysicsPart>();
  private readonly queues: [PhysicsPart[], PhysicsPart[], PhysicsPart[]] = [[], [], []];
  private readonly retired: number[] = [];
  private readonly warned = new Set<string>();

  private readonly events: REventQueue;
  private readonly raw: RawVector | null;
  private readonly rawSet: RawBodies | null;
  private owed = 0;
  private sweepAt = 0;
  private disposed = false;

  // Scratch for the event drain.
  private cn = 0;
  private cx = 0;
  private cy = 0;
  private flipped = false;
  private readonly sbuf = new Float32Array(2);

  constructor(scene: Scene, rapier: Rapier, settings: WorldSettings) {
    this.scene = scene;
    this.rapier = rapier;
    this.settings = { ...settings, layers: resolveLayers(settings.layers) };
    this.world = new rapier.World({ x: settings.gravityX / settings.scale, y: settings.gravityY / settings.scale });
    this.world.timestep = 1 / settings.rate;
    this.events = new rapier.EventQueue(true);
    // The wasm body set and a reusable raw vector, when this Rapier build exposes them: velocity writes and position reads then allocate nothing.
    const set = (this.world.bodies as unknown as { raw?: RawBodies }).raw;
    this.rawSet = typeof set?.rbSetLinvel === "function" && typeof set.rbTranslation === "function" ? set : null;
    this.raw = this.rawSet === null ? null : (rapier.VectorOps.intoRaw({ x: 0, y: 0 }) as unknown as RawVector);
    worlds.set(scene, this);
    scene.physics = this;
  }

  // ------------------------------------------------------------------ settings

  /** Removes every Rapier object and queues the active parts again, so they are rebuilt at the next step (in new units, for instance). Used by `configure`. */
  rebuild(): void {
    const parts = this.made.slice();
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i]!.__made) this.drop(parts[i]!);
  }

  // ------------------------------------------------------------------ part lifecycle

  /** A part became active: create its Rapier objects at the next step, or re-enable the ones it has. */
  enable(p: PhysicsPart): void {
    p.__world = this;
    if (!p.__made) {
      this.queue(p);
      return;
    }
    p.__resume(this);
    this.activate(p);
  }

  /** A part became inactive. Bodies and colliders are disabled in place (so a pooled prefab respawns without allocating); joints are removed. */
  disable(p: PhysicsPart): void {
    p.__wq = false;
    if (!p.__made) return;
    if (p.__pk === PK.joint) {
      this.drop(p);
      return;
    }
    this.deactivate(p);
    p.__suspend(this);
  }

  /** Rebuilds a part's Rapier objects from its fields. It is made again at the next step. */
  remake(p: PhysicsPart): void {
    if (p.__made) this.drop(p);
  }

  /**
   * A part's component was destroyed. A pooled prefab instance is "destroyed" every time it is
   * recycled, and comes back at the next spawn: its Rapier objects stay, disabled, so spawning
   * again costs no allocation. Anything else is removed for good.
   */
  destroy(p: PhysicsPart): void {
    p.__wq = false;
    if (p.__made && p.__pk !== PK.joint && !p.__dead && this.inPool(p)) return;
    p.__world = null;
    if (p.__made) this.drop(p);
  }

  /** True when the part is on a prefab instance that the scene will keep in its pool. */
  private inPool(p: PhysicsPart): boolean {
    for (let n: SceneNode | null = p.node; n !== null; n = n.parent) if (n.owner !== null) return !n.broken;
    return false;
  }

  /** Removes the Rapier objects of parts that were retired without a chance to say so (a freed prefab instance, a removed component). */
  private sweep(): void {
    const items = this.made;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i]!;
      if (p.__dead) {
        p.__world = null;
        this.drop(p);
      }
    }
  }

  private queue(p: PhysicsPart): void {
    if (p.__wq) return;
    p.__wq = true;
    this.queues[p.__pk - 1]!.push(p);
  }

  private activate(p: PhysicsPart): void {
    if (p.__aidx >= 0) return;
    if (p.__pk === PK.body) this.bodies.add(p as RigidBody);
    else if (p.__pk === PK.collider) this.colliders.add(p as ColliderBase);
    else this.joints.add(p);
  }

  private deactivate(p: PhysicsPart): void {
    if (p.__aidx < 0) return;
    if (p.__pk === PK.body) this.bodies.remove(p as RigidBody);
    else if (p.__pk === PK.collider) this.colliders.remove(p as ColliderBase);
    else this.joints.remove(p);
  }

  /**
   * Removes a part's Rapier objects. The component keeps its state and is queued again when it is
   * still active, so a collider whose body went away is rebuilt on a fixed anchor of its own.
   */
  private drop(p: PhysicsPart): void {
    if (p.__pk === PK.body) {
      // Colliders and joints go first: Rapier removes them with the body anyway.
      for (const c of (p as RigidBody).__cols.slice()) if (c.__made) this.drop(c);
      for (const j of this.joints.items.slice()) if (j.__uses(p as RigidBody)) this.drop(j);
    }
    this.deactivate(p);
    p.__drop(this);
    p.__made = false;
    const at = this.made.indexOf(p);
    this.made[at] = this.made[this.made.length - 1]!;
    this.made.pop();
    if (p.__live && p.__world === this) this.queue(p);
  }

  /** Creates the Rapier objects of every queued part, bodies first. */
  private flush(): void {
    for (let k = 0; k < 3; k++) {
      const q = this.queues[k]!;
      const n = q.length;
      if (n === 0) continue;
      // Parts that cannot be made yet (a joint whose target has no body) stay queued for the next step.
      let keep = 0;
      for (let i = 0; i < n; i++) {
        const p = q[i]!;
        if (!p.__wq) continue;
        p.__wq = false;
        if (p.__made || p.__world !== this) continue;
        if (p.__make(this)) {
          p.__made = true;
          this.made.push(p);
          this.activate(p);
        } else if (p.__live) {
          p.__wq = true;
          q[keep++] = p;
        }
      }
      // Anything queued while this loop ran sits after `n`.
      for (let i = n; i < q.length; i++) q[keep++] = q[i]!;
      while (q.length > keep) q.pop();
    }
  }

  // ------------------------------------------------------------------ helpers for parts

  /** The made rigid body that owns colliders on `node`: the nearest one on the node or its ancestors. */
  ownerOf(node: SceneNode): RigidBody | null {
    for (let n: SceneNode | null = node; n !== null; n = n.parent) {
      const comps = n.components;
      for (let i = 0; i < comps.length; i++) {
        const c = comps[i] as PhysicsPart;
        if (c.__pk === PK.body && c.__made) return c as RigidBody;
      }
    }
    return null;
  }

  /** Layer and mask names to Rapier collision groups: membership in the high 16 bits, filter in the low 16. */
  groups(layer: string, mask: readonly string[], node: SceneNode, component: string): number {
    const layers = this.settings.layers;
    let member = layers.indexOf(layer);
    if (member < 0) {
      this.warnLayer(layer, node, component);
      member = layers.indexOf(DEFAULT_LAYER);
    }
    let filter = 0xffff;
    if (mask.length > 0) {
      filter = 0;
      for (let i = 0; i < mask.length; i++) {
        const bit = layers.indexOf(mask[i]!);
        if (bit < 0) this.warnLayer(mask[i]!, node, component);
        else filter |= 1 << bit;
      }
    }
    return (((1 << member) << 16) | filter) >>> 0;
  }

  /** True when `name` is allowed by a mask of layer names (an empty mask allows every layer). */
  static allows(mask: readonly string[], name: string): boolean {
    return mask.length === 0 || mask.includes(name);
  }

  private warnLayer(name: string, node: SceneNode, component: string): void {
    this.warnOnce(
      name,
      "physics/unknown-layer",
      `layer \`${name}\` of \`${component}\` on \`${node.id}\` is not declared by the artboard`,
      node,
      component,
      "add it to `physics { layers [...] }`",
    );
  }

  /** Reports a warning once per `key`: parts that cannot be made, a layer that does not exist. */
  warnOnce(key: string, code: string, message: string, node: SceneNode, component: string, hint: string): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.scene.report({ severity: "warning", code, message, span: ZERO_SPAN, component, nodeId: node.id, hint });
  }

  /**
   * Writes the velocity in `lv` (meters per second) into a Rapier body. It takes the value from a
   * typed array because a double passed as an argument to a call that is not inlined, or stored in
   * an object field, can be boxed, which is garbage on every call. Uses the reusable raw vector when the build exposes it, so a script
   * that sets `velocity` every frame does not allocate.
   */
  setLinvel(body: { handle: number; setLinvel(v: Vector, wake: boolean): void }): void {
    const raw = this.raw;
    if (raw !== null) {
      raw.x = this.lv[0]!;
      raw.y = this.lv[1]!;
      this.rawSet!.rbSetLinvel(body.handle, raw, true);
    } else {
      this.nv.x = this.lv[0]!;
      this.nv.y = this.lv[1]!;
      body.setLinvel(this.nv, true);
    }
  }

  /** Where `locate` left the scene-space position of a node, in px. */
  wx = 0;
  wy = 0;

  /**
   * Puts the scene-space position of `node` (its own position plus its parents') in `wx, wy`. It
   * fills fields instead of returning numbers on purpose: a call that is not inlined boxes the
   * double it returns, which is garbage every call, and this one runs for every tracked collider every step.
   */
  locate(node: SceneNode): void {
    const px = this.scene.px;
    const py = this.scene.py;
    let x = px[node.slot]!;
    let y = py[node.slot]!;
    for (let p = node.parent; p !== null; p = p.parent) {
      x += px[p.slot]!;
      y += py[p.slot]!;
    }
    this.wx = x;
    this.wy = y;
  }

  /**
   * Reads a body's position (meters) into `out` through the wasm scratch buffer. The public
   * `translation()` allocates a small wrapper per call; this does not.
   */
  translationOf(body: RRigidBody, out: Vector): void {
    if (this.rawSet !== null) {
      this.rawSet.rbTranslation(body.handle, this.sbuf);
      out.x = this.sbuf[0]!;
      out.y = this.sbuf[1]!;
    } else body.translation(out);
  }

  /**
   * Distributes `mass` over the colliders of a body by area, or restores their own densities when
   * `mass` is 0. Rapier derives the body's mass from the collider densities.
   */
  refreshMass(rb: RigidBody): void {
    const cols = rb.__cols;
    let area = 0;
    if (rb.mass > 0) for (let i = 0; i < cols.length; i++) if (cols[i]!.__col !== null) area += cols[i]!.__col!.volume();
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i]!;
      if (c.__col !== null) c.__col.setDensity(rb.mass > 0 && area > 0 ? rb.mass / area : c.density);
    }
    rb.__aMass = rb.mass;
  }

  // ------------------------------------------------------------------ the tick

  /**
   * Runs one fixed tick of physics. The scene calls it after the `fixedUpdate` hooks and delivers
   * the collision callbacks right after it returns.
   */
  step(dt: number): void {
    if (this.disposed) return;
    this.flush();
    if ((this.sweepAt++ & 63) === 63) this.sweep();
    this.push(dt);
    this.owed += dt * this.settings.rate;
    let n = Math.floor(this.owed + 1e-6);
    this.owed -= n;
    if (n > 8) n = 8;
    for (let i = 0; i < n; i++) {
      this.world.step(this.events);
      this.stepCount++;
      this.events.drainCollisionEvents(this.onEvent);
    }
    if (n > 0) this.pull();
    // Removed colliders can be forgotten now that their last events were delivered.
    const r = this.retired;
    while (r.length > 0) this.byHandle.delete(r.pop()!);
  }

  /** Script-side changes go into Rapier. */
  private push(dt: number): void {
    const bs = this.bodies.items;
    for (let i = 0; i < bs.length; i++) bs[i]!.__push(this, dt);
    const cs = this.colliders.items;
    for (let i = 0; i < cs.length; i++) cs[i]!.__sync(this);
    const js = this.joints.items;
    for (let i = 0; i < js.length; i++) js[i]!.__sync(this);
  }

  /** Rapier results go into the scene's transform arrays. */
  private pull(): void {
    const bs = this.bodies.items;
    for (let i = 0; i < bs.length; i++) bs[i]!.__pull(this);
  }

  /** Marks a collider's handle for removal after the next event drain. */
  retire(handle: number): void {
    this.retired.push(handle);
  }

  // ------------------------------------------------------------------ events

  /** Preallocated: Rapier calls it once per contact start or stop. */
  private readonly onEvent = (h1: number, h2: number, started: boolean): void => {
    const a = this.byHandle.get(h1);
    const b = this.byHandle.get(h2);
    if (a === undefined || b === undefined) return;
    const trigger = a.sensor || b.sensor;
    const kind = trigger ? (started ? COLLISION.triggerEnter : COLLISION.triggerExit) : started ? COLLISION.enter : COLLISION.exit;
    let nx = 0;
    let ny = 0;
    let px = 0;
    let py = 0;
    if (started && a.__col !== null && b.__col !== null) {
      const s = this.settings.scale;
      this.cn = 0;
      if (!trigger) this.world.contactPair(a.__col, b.__col, this.onManifold);
      if (this.cn > 0) {
        // `cx, cy` point from b to a when the pair was flipped, else from a to b.
        nx = this.flipped ? this.cx : -this.cx;
        ny = this.flipped ? this.cy : -this.cy;
        px = this.tv.x * s;
        py = this.tv.y * s;
      } else {
        // A sensor has no contact points: no normal, and the point is where the other node is.
        this.locate(b.node);
        px = this.wx;
        py = this.wy;
      }
    }
    if (!trigger) {
      // `ny` is a's normal (pointing away from b): up is negative. b's is the opposite.
      if (started) {
        if (ny < -0.7) a.__under.push(b);
        if (ny > 0.7) b.__under.push(a);
      } else {
        a.__stopUnder(b);
        b.__stopUnder(a);
      }
    }
    this.deliver(kind, a, b, nx, ny, px, py);
    // `0 - n`, not `-n`: a zero normal stays +0.
    this.deliver(kind, b, a, 0 - nx, 0 - ny, px, py);
  };

  /** Preallocated: reads the first contact point of a manifold. */
  private readonly onManifold = (m: TempContactManifold, flipped: boolean): void => {
    if (m.numContacts() === 0) return;
    this.cn = m.numContacts();
    this.flipped = flipped;
    m.normal(this.nv);
    this.cx = this.nv.x;
    this.cy = this.nv.y;
    m.solverContactPoint(0, this.tv);
  };

  private deliver(kind: number, target: ColliderBase, other: ColliderBase, nx: number, ny: number, px: number, py: number): void {
    const body = other.__owner ?? STATIC_BODY;
    const scene = this.scene;
    scene.pushCollision(kind, target.node, other.node, body, nx, ny, px, py);
    // A collider on a child of the body also tells the body's node.
    const owner = target.__owner;
    if (owner !== null && owner.node !== target.node) scene.pushCollision(kind, owner.node, other.node, body, nx, ny, px, py);
  }

  // ------------------------------------------------------------------ grounded

  /**
   * True when the body touches something below it: a contact whose normal points up (steeper
   * than 45 degrees from horizontal), against a layer in the body's `groundMask`.
   *
   * Contacts are classified when they start (their normal is read once, from the contact event),
   * so asking costs a few comparisons and allocates nothing. Rapier's own contact queries
   * allocate a wrapper per call, which is too much for something a script reads every frame.
   */
  groundedOf(rb: RigidBody): boolean {
    if (!rb.__made || rb.__type === 2) return false;
    const cols = rb.__cols;
    for (let i = 0; i < cols.length; i++) {
      const under = cols[i]!.__under;
      for (let k = 0; k < under.length; k++) if (PhysicsWorld.allows(rb.groundMask, under[k]!.layer)) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ introspection

  /** Rigid bodies that are active right now. */
  get bodyCount(): number {
    return this.bodies.items.length;
  }

  /** Colliders that are active right now. */
  get colliderCount(): number {
    return this.colliders.items.length;
  }

  /** Frees the Rapier world and detaches it from the scene. Components keep their state. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const p of this.made) {
      p.__forget();
      p.__made = false;
      p.__wq = false;
      p.__aidx = -1;
      p.__world = null;
    }
    for (const q of this.queues) for (const p of q) p.__wq = false;
    this.events.free();
    this.world.free();
    if (worlds.get(this.scene) === this) worlds.delete(this.scene);
    if (this.scene.physics === this) this.scene.physics = null;
  }
}


/**
 * Creates the physics world of a scene and activates the physics components it already has.
 * Call it after `loadScene` and before the first `advance`, once Rapier is loaded.
 *
 * @example
 * const rapier = await ensurePhysics();
 * const { scene } = loadScene(file, { registry });
 * const world = attachPhysics(scene, rapier, physicsSettings(artboard.physics));
 */
export function attachPhysics(scene: Scene, rapier: Rapier, settings: WorldSettings): PhysicsWorld {
  const existing = worldOf(scene);
  if (existing !== null) existing.dispose();
  const world = new PhysicsWorld(scene, rapier, settings);
  for (const n of scene.nodes) {
    if (n === null) continue;
    for (const c of n.components) {
      const p = c as PhysicsPart;
      if (p.__pk !== undefined && c.__live) world.enable(p);
    }
  }
  return world;
}
