/**
 * The `Component` base class and the per-class hook table.
 *
 * Users write `class X extends Component { @field speed = 1; update(dt) { ... } }`. The
 * engine builds a bitmask of the hooks a class overrides once, at registration, and the
 * dispatcher only ever visits components that implement the hook it is running.
 */
import type { ComponentSchema, Diagnostic, Value } from "@griddle/lang";
import type { SceneNode } from "./node";
import type { Scene } from "./scene";
import type { TimeView } from "./time";
import type { Collision, Ctor } from "./types";

/** Hook bits of {@link ClassInfo.mask}. */
export const HOOK = {
  awake: 1 << 0,
  start: 1 << 1,
  fixedUpdate: 1 << 2,
  update: 1 << 3,
  lateUpdate: 1 << 4,
  onEnable: 1 << 5,
  onDisable: 1 << 6,
  onDestroy: 1 << 7,
  onCollisionEnter: 1 << 8,
  onCollisionExit: 1 << 9,
  onTriggerEnter: 1 << 10,
  onTriggerExit: 1 << 11,
} as const;

/** Names of the hooks, in the order of {@link HOOK}. */
export const HOOK_NAMES = Object.keys(HOOK) as (keyof typeof HOOK)[];

/** Component class that the engine can construct (no constructor arguments). */
export type ComponentClass<T extends Component = Component> = new () => T;

/** What the engine knows about one registered component class. */
export interface ClassInfo {
  /** Type name as written in `.grd` (the export name). */
  readonly name: string;
  readonly ctor: ComponentClass;
  /** Bitmask of the hooks the class overrides. */
  readonly mask: number;
  /** `static unique = true` on the class. */
  readonly unique: boolean;
  readonly schema: ComponentSchema;
}

/**
 * Computes which hooks a class overrides. A hook counts when the prototype chain has a
 * function of that name; the base class declares no hook bodies, so presence means override.
 *
 * @example
 * computeMask(PlayerController) & HOOK.update; // non-zero
 */
export function computeMask(ctor: ComponentClass): number {
  let mask = 0;
  const proto = ctor.prototype as Record<string, unknown>;
  for (const name of HOOK_NAMES) {
    if (typeof proto[name] === "function") mask |= HOOK[name];
  }
  return mask;
}

/** Field values a pooled or spawned component starts from, in schema order, with the enable flag. */
export interface ComponentTemplate {
  readonly values: readonly Value[];
  readonly enabled: boolean;
  readonly extra: readonly ExtraField[];
}

/** One field the file contains but the class does not declare. It is kept and written back. */
export interface ExtraField {
  key: string;
  value: Value;
}

/** Lifecycle state of a component instance. */
export const PHASE = { created: 0, awake: 1, destroyed: 2 } as const;

/** Thrown by `require` when the sibling is missing. The scene turns it into a diagnostic. */
export class RequireError extends Error {
  constructor(
    readonly diagnostic: Diagnostic,
    message: string,
  ) {
    super(message);
    this.name = "RequireError";
  }
}

let constructing: { node: SceneNode; info: ClassInfo } | null = null;

/**
 * Builds a component instance. Components take no constructor arguments; the base
 * constructor reads the node from this call, so field initializers can already use `this.node`.
 *
 * @example
 * const c = construct(info, node);
 */
export function construct<T extends Component>(info: ClassInfo, node: SceneNode): T {
  const previous = constructing;
  constructing = { node, info };
  try {
    return new (info.ctor as ComponentClass<T>)();
  } finally {
    constructing = previous;
  }
}

/**
 * Base class of every behavior. Override any of the lifecycle hooks; all are optional.
 *
 * Order per frame: `fixedUpdate` (0 to 5 times, 60 Hz), collision callbacks, `update`,
 * state machines, timelines, bindings, `lateUpdate`. `awake` runs when the node is
 * instantiated, `start` before the first `update` after the component first becomes active.
 *
 * @example
 * export class Spin extends Component {
 *   @field({ min: 0 }) speed = 1;
 *   update(dt: number) { this.node.x += this.speed * dt; }
 * }
 */
export abstract class Component {
  /** When `true`, a node can hold at most one component of this class. */
  static unique?: boolean;

  /** The node this component is attached to. */
  readonly node: SceneNode;

  /** @internal Class info, set by the scene right after construction. */
  __info: ClassInfo;
  /** @internal The `enabled` flag as set by the user. */
  __enabled = true;
  /** @internal Enabled, awake, and on an active node. */
  __live = false;
  /** @internal Live and started: the dispatcher runs only these. */
  __run = false;
  /** @internal `start` has been called. */
  __started = false;
  /** @internal Waiting in the scene's start queue. */
  __queued = false;
  /** @internal Removed for good. Dispatch lists drop it on the next compaction. */
  __dead = false;
  /** @internal One of {@link PHASE}. */
  __phase: number = PHASE.created;
  /** @internal Registration order. Decides the order inside each dispatch list. */
  __order = 0;
  /** @internal Fields of the file the class does not declare. */
  __extra: ExtraField[] = [];
  /** @internal Values to reset to when a pooled instance is reused. */
  __template: ComponentTemplate | null = null;
  /** @internal Guards against an error handler failing while it handles a failure. */
  __failing = false;
  /** @internal Names of reference fields that did not resolve, so they are written back. */
  __unresolved: Record<string, string> | null = null;

  constructor() {
    if (constructing === null) {
      throw new Error("Components are created by the engine. Use node.addComponent(Type) or declare them in a .grd file.");
    }
    this.node = constructing.node;
    this.__info = constructing.info;
  }

  /** The scene this component lives in. */
  get scene(): Scene {
    return this.node.scene;
  }

  /** The scene clock. `now` is in ms, `dt` in seconds. */
  get time(): TimeView {
    return this.node.scene.time;
  }

  /** Disabled components receive no hooks. Changing it fires `onEnable` or `onDisable` right away. */
  get enabled(): boolean {
    return this.__enabled;
  }
  set enabled(value: boolean) {
    if (value === this.__enabled) return;
    this.__enabled = value;
    this.node.scene.refreshLive(this);
  }

  /**
   * First component of the given type on this node (subclasses count), or `null`.
   *
   * @example
   * const body = this.get(RigidBody);
   */
  get<T extends Component>(type: Ctor<T>): T | null {
    return this.node.get(type);
  }

  /**
   * Every component of the given type on this node. Pass `out` to reuse an array in hot code.
   *
   * @example
   * const colliders = this.getAll(BoxCollider);
   */
  getAll<T extends Component>(type: Ctor<T>, out?: T[]): readonly T[] {
    return this.node.getAll(type, out);
  }

  /**
   * Like `get`, but a missing component is an error: the scene reports a diagnostic
   * `core/missing-component` and disables this component.
   *
   * @example
   * start() { this.body = this.require(RigidBody); }
   */
  require<T extends Component>(type: Ctor<T>): T {
    return this.node.require(type, this);
  }

  awake?(): void;
  start?(): void;
  fixedUpdate?(dt: number): void;
  update?(dt: number): void;
  lateUpdate?(dt: number): void;
  onEnable?(): void;
  onDisable?(): void;
  onDestroy?(): void;
  onCollisionEnter?(hit: Collision): void;
  onCollisionExit?(hit: Collision): void;
  onTriggerEnter?(hit: Collision): void;
  onTriggerExit?(hit: Collision): void;
}
