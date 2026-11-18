/**
 * The scene: nodes, components and the per-frame pipeline.
 *
 * Frame order (`advance`):
 * `input sample` → `field edits` → `start` → `fixedUpdate × n` with physics steps and
 * collision callbacks → `update` → state machines → timelines → bindings → `lateUpdate` →
 * deferred destroy. Rendering is the host's job and happens after `advance`.
 *
 * Nothing in `advance` allocates in steady state: the dispatch lists, queues and event
 * pools are reused, and no closures are created per frame.
 */
import type { Diagnostic, Value } from "@griddle/lang";
import { ZERO_SPAN } from "@griddle/lang";
import type { ClassInfo, ComponentClass } from "./component";
import { Component, HOOK, HOOK_NAMES, PHASE, RequireError, construct } from "./component";
import { invalidateBindings, updateBindings, type Binding } from "./binding";
import { Queue, removeItem } from "./arrays";
import { Dispatcher, LIST } from "./dispatch";
import { InputState, setActiveInput } from "./input";
import { FixedStepper } from "./loop";
import { MachineRunner } from "./machine";
import { NF, SceneNode } from "./node";
import type { RuntimeRegistry } from "./runtime-registry";
import { resolveRefs } from "./refs";
import type { SourceMapLookup } from "./source-map";
import { Time } from "./time";
import { applyTimeline, type Timeline } from "./timeline";
import type { AssetResolver, Collision, CoreDiagnostic, Ctor, NodeInputSource, PhysicsBody } from "./types";
import type { ViewModelInstance } from "./viewmodel";
import type { PrefabImpl } from "./prefab";
import { liveFromValue } from "./values";

/** Anything that advances a physics world. `@griddle/physics` implements it. */
export interface PhysicsStepper {
  /** Steps the world by `dt` seconds and pushes contact events with `pushCollision`. */
  step(dt: number): void;
}

/** Options of {@link Scene}. */
export interface SceneOptions {
  /** Where component classes are looked up. Required except for throwaway scenes. */
  registry?: RuntimeRegistry;
  /** Initial node capacity. The typed arrays grow when it is exceeded. Default 256. */
  capacity?: number;
  /** Artboard size in px. Default 96 × 64. */
  width?: number;
  height?: number;
  /**
   * Wrap every hook call in try/catch so one failing component is disabled and reported
   * instead of stopping the frame. Default `true`. Exported games set `false`.
   */
  dev?: boolean;
  /** Resolves `asset` fields. By default an asset resolves to `{ path }`. */
  assets?: AssetResolver;
}

/** Kinds of collision events. */
export const COLLISION = { enter: 0, exit: 1, triggerEnter: 2, triggerExit: 3 } as const;

const COLLISION_HOOKS = [HOOK.onCollisionEnter, HOOK.onCollisionExit, HOOK.onTriggerEnter, HOOK.onTriggerExit] as const;
const COLLISION_NAMES = ["onCollisionEnter", "onCollisionExit", "onTriggerEnter", "onTriggerExit"] as const;
const MAX_DIAGNOSTICS = 256;
/** The fixed step in seconds. A constant, so passing it to hooks never makes a new number. */
const FIXED_DT = 1 / 60;

interface FieldEdit {
  c: Component;
  key: string;
  value: Value;
}

/** A timeline playing outside any state machine. See `playback.ts`. */
export interface Playback {
  tl: Timeline;
  /** Scene time in whole ms when it started. */
  start: number;
}

/**
 * A running scene.
 *
 * @example
 * const { scene } = loadScene(file, { registry });
 * scene.advance(1 / 60);
 */
export class Scene {
  readonly time = new Time();
  readonly input = new InputState();
  readonly stepper = new FixedStepper();
  readonly dispatcher = new Dispatcher();
  /**
   * Source maps used to point script errors at .ts sources. Set by the editor to a `SourceMaps`;
   * shipped games leave it 
ull and report raw stacks.
   */
  sourceMaps: SourceMapLookup | null = null;
  /** Problems found while the scene runs, newest last. Capped; see `droppedDiagnostics`. */
  readonly diagnostics: CoreDiagnostic[] = [];
  droppedDiagnostics = 0;
  /** Called for every diagnostic as it is reported. */
  onDiagnostic: ((d: CoreDiagnostic) => void) | null = null;
  /** Called when a state machine changes state (for live-region announcements). */
  onStateChange: ((machine: string, state: string) => void) | null = null;
  /** `artboard ... fit pad=N`: the renderer sizes the camera (the view) to the content plus this many pixels; -1 is a fixed size. */
  fitPad = -1;
  /** Called by {@link Scene.switchArtboard}; the player sets it (and switches after the current frame). */
  onSwitch: ((artboard: string) => void) | null = null;
  /** Called by {@link Scene.emit}: how a script talks to the host page (`player.on("event", ...)`). */
  onEvent: ((name: string, payload: unknown) => void) | null = null;
  /** Interaction state of the nodes, read by `when node.hovered` conditions. `null` reads as nothing hovered, pressed or focused. */
  nodeInputs: NodeInputSource | null = null;

  /** Artboard size in px. */
  readonly width: number;
  readonly height: number;
  /** `true` wraps hook calls so one failing component cannot stop the scene. */
  dev: boolean;
  assets: AssetResolver;
  physics: PhysicsStepper | null = null;

  // Transform struct of arrays, indexed by node slot.
  px: Float32Array;
  py: Float32Array;
  pw: Float32Array;
  ph: Float32Array;
  pvalue: Float32Array;
  pframe: Float32Array;
  /** Opacity 0..1 (multiplied down the tree when drawn). */
  popacity: Float32Array;
  /** Blend mode index into `BLEND_NAMES` (0 normal). */
  pblend: Uint8Array;
  flags: Uint8Array;
  /** Node by slot. `null` for free slots. Pooled nodes keep their slot. */
  nodes: (SceneNode | null)[] = [];

  readonly root: SceneNode;
  /** The camera node. `.width` and `.height` are the artboard size. */
  camera: SceneNode;

  readonly ids = new Map<string, SceneNode>();
  readonly viewModels = new Map<string, ViewModelInstance>();
  readonly viewModelList: ViewModelInstance[] = [];
  readonly prefabs = new Map<string, PrefabImpl>();
  readonly timelines = new Map<string, Timeline>();
  readonly bindings: Binding[] = [];
  readonly machines: MachineRunner[] = [];

  private readonly registryRef: RuntimeRegistry | null;
  private freeSlots: number[] = [];
  private orderSeq = 0;
  private readonly startQueue = new Queue<Component>();
  private readonly destroyQueue = new Queue<SceneNode>();
  private readonly edits: FieldEdit[] = [];
  /** Standalone timeline playbacks. Managed by `playTimeline` and `stopTimeline`. */
  readonly playbacks: Playback[] = [];
  private readonly collisionPool: Collision[] = [];
  private readonly collisionKinds: number[] = [];
  private readonly collisionTargets: SceneNode[] = [];
  private collisionCount = 0;
  private disposed = false;

  constructor(options: SceneOptions = {}) {
    const cap = Math.max(4, options.capacity ?? 256);
    this.registryRef = options.registry ?? null;
    this.width = options.width ?? 96;
    this.height = options.height ?? 64;
    this.dev = options.dev ?? true;
    this.assets = options.assets ?? ((path) => ({ path }));
    this.px = new Float32Array(cap);
    this.py = new Float32Array(cap);
    this.pw = new Float32Array(cap);
    this.ph = new Float32Array(cap);
    this.pvalue = new Float32Array(cap);
    this.pframe = new Float32Array(cap);
    this.popacity = new Float32Array(cap);
    this.pblend = new Uint8Array(cap);
    this.flags = new Uint8Array(cap);
    this.root = this.createNode("group", "scene", null);
    this.camera = this.createNode("camera", "camera", this.root);
    this.camera.width = this.width;
    this.camera.height = this.height;
    this.root.built = true;
    this.camera.built = true;
    this.root.template = this.root.snapshot();
    this.camera.template = this.camera.snapshot();
  }

  /** The component registry. Throws for a scene created without one. */
  get registry(): RuntimeRegistry {
    if (this.registryRef === null) throw new Error("This scene was created without a component registry");
    return this.registryRef;
  }

  /**
   * Asks the player to show another artboard of the project (a menu to a settings screen). The switch happens after the
   * current frame; this scene is then disposed. Without a player (a test, a bare scene) nothing happens.
   *
   * @example
   * this.scene.switchArtboard("Settings");
   */
  switchArtboard(name: string): void {
    this.onSwitch?.(name);
  }

  // ------------------------------------------------------------------ nodes

  /**
   * Creates a node. It is active, visible, at 0,0, and has no components. Use `buildNode` to create from `.grd`.
   *
   * @example
   * const group = scene.createNode("group", "effects", scene.root);
   */
  createNode(type: SceneNode["type"], id: string, parent: SceneNode | null): SceneNode {
    let slot = this.freeSlots.pop();
    if (slot === undefined) {
      slot = this.nodes.length;
      if (slot >= this.px.length) this.grow(this.px.length * 2);
      this.nodes.push(null);
    }
    const node = new SceneNode(this, slot, type, id);
    this.nodes[slot] = node;
    this.px[slot] = 0;
    this.py[slot] = 0;
    this.pw[slot] = 0;
    this.ph[slot] = 0;
    this.pvalue[slot] = 0;
    this.pframe[slot] = 0;
    this.popacity[slot] = 1;
    this.pblend[slot] = 0;
    const inherited = parent === null ? NF.activeInHierarchy : this.flags[parent.slot]! & NF.activeInHierarchy;
    this.flags[slot] = NF.visible | NF.activeSelf | NF.dirty | inherited;
    if (parent !== null) {
      node.parent = parent;
      parent.children.push(node);
    }
    return node;
  }

  private grow(cap: number): void {
    const regrow = (a: Float32Array): Float32Array => {
      const b = new Float32Array(cap);
      b.set(a);
      return b;
    };
    this.px = regrow(this.px);
    this.py = regrow(this.py);
    this.pw = regrow(this.pw);
    this.ph = regrow(this.ph);
    this.pvalue = regrow(this.pvalue);
    this.pframe = regrow(this.pframe);
    this.popacity = regrow(this.popacity);
    const b = new Uint8Array(cap);
    b.set(this.pblend);
    this.pblend = b;
    const f = new Uint8Array(cap);
    f.set(this.flags);
    this.flags = f;
  }

  /**
   * Sends a named event to the host (`player.on("event", ...)`). Does nothing when nobody listens.
   *
   * @example
   * this.scene.emit("level-complete", { score: 120 });
   */
  emit(name: string, payload?: unknown): void {
    if (this.onEvent !== null) this.onEvent(name, payload);
  }

  /** Finds a node registered by id (artboard nodes and the camera), or `null`. */
  find(id: string): SceneNode | null {
    return this.ids.get(id) ?? null;
  }

  /** Moves `node` under `parent` (the root when omitted), keeping its slot. */
  attach(node: SceneNode, parent: SceneNode = this.root): void {
    if (node.parent !== null) removeItem(node.parent.children, node);
    node.parent = parent;
    parent.children.push(node);
    this.recomputeActive(node);
  }

  /** Sets a node's own active switch. */
  setNodeActive(node: SceneNode, active: boolean): void {
    const was = (this.flags[node.slot]! & NF.activeSelf) !== 0;
    if (was === active) return;
    this.flags[node.slot] = active ? this.flags[node.slot]! | NF.activeSelf : this.flags[node.slot]! & ~NF.activeSelf;
    this.recomputeActive(node);
  }

  private recomputeActive(node: SceneNode): void {
    const parentActive = node.parent === null || (this.flags[node.parent.slot]! & NF.activeInHierarchy) !== 0;
    const next = parentActive && (this.flags[node.slot]! & NF.activeSelf) !== 0;
    const was = (this.flags[node.slot]! & NF.activeInHierarchy) !== 0;
    if (next === was) return;
    this.flags[node.slot] = next ? this.flags[node.slot]! | NF.activeInHierarchy : this.flags[node.slot]! & ~NF.activeInHierarchy;
    const comps = node.components;
    for (let i = 0; i < comps.length; i++) this.refreshLive(comps[i]!);
    const kids = node.children;
    for (let i = 0; i < kids.length; i++) this.recomputeActive(kids[i]!);
  }

  // ------------------------------------------------------------------ components

  /** Creates a component of `info` on `node` and registers it for dispatch. It is not awake yet. */
  makeComponent(node: SceneNode, info: ClassInfo): Component {
    const c = construct(info, node);
    c.__order = ++this.orderSeq;
    node.components.push(c);
    this.dispatcher.add(c);
    return c;
  }

  /** Implementation of `node.addComponent`. */
  addComponent<T extends Component>(node: SceneNode, type: ComponentClass<T>, values?: Readonly<Record<string, unknown>>): T | null {
    const info = this.registry.infoOf(type);
    if (info.unique && node.get(type) !== null) {
      this.report({
        severity: "error",
        code: "core/duplicate-component",
        message: `\`${info.name}\` is unique and node \`${node.id}\` already has one`,
        span: ZERO_SPAN,
        component: info.name,
        nodeId: node.id,
      });
      return null;
    }
    const c = this.makeComponent(node, info) as T;
    if (values !== undefined) {
      const rec = c as unknown as Record<string, unknown>;
      for (const key of Object.keys(values)) rec[key] = values[key];
    }
    if (node.built) {
      this.awakeComponent(c);
      this.refreshLive(c);
    }
    return c;
  }

  /** Implementation of `node.removeComponent`. */
  removeComponent(c: Component): void {
    const list = c.node.components;
    const at = list.indexOf(c);
    if (at < 0) return;
    this.destroyComponent(c);
    list.splice(at, 1);
    this.dispatcher.retire(c);
  }

  /** Runs `awake` (after resolving reference fields) for every component of the subtree, then makes them live. */
  awakeSubtree(node: SceneNode): void {
    this.awakeNodes(node);
    this.enableNodes(node);
  }

  private awakeNodes(node: SceneNode): void {
    const comps = node.components;
    for (let i = 0; i < comps.length; i++) this.awakeComponent(comps[i]!);
    node.built = true;
    const kids = node.children;
    for (let i = 0; i < kids.length; i++) this.awakeNodes(kids[i]!);
  }

  private enableNodes(node: SceneNode): void {
    const comps = node.components;
    for (let i = 0; i < comps.length; i++) this.refreshLive(comps[i]!);
    const kids = node.children;
    for (let i = 0; i < kids.length; i++) this.enableNodes(kids[i]!);
  }

  /** Resolves reference fields and runs `awake` for one component. Does nothing when it is already awake. */
  awakeComponent(c: Component): void {
    if (c.__phase === PHASE.awake) return;
    c.__phase = PHASE.awake;
    resolveRefs(this, c);
    this.callHook(c, HOOK.awake);
  }

  /** Disables a component (firing `onDisable`) and runs `onDestroy`. */
  destroyComponent(c: Component): void {
    if (c.__phase !== PHASE.awake) {
      c.__phase = PHASE.destroyed;
      return;
    }
    const wasEnabled = c.__enabled;
    c.__enabled = false;
    this.refreshLive(c);
    c.__enabled = wasEnabled;
    c.__phase = PHASE.destroyed;
    this.callHook(c, HOOK.onDestroy);
    c.__live = false;
    c.__run = false;
  }

  /**
   * Re-evaluates whether a component is live (enabled, awake, on an active node) and fires
   * `onEnable` or `onDisable` when that changed.
   */
  refreshLive(c: Component): void {
    const live =
      c.__enabled && c.__phase === PHASE.awake && !c.__dead && (this.flags[c.node.slot]! & NF.activeInHierarchy) !== 0;
    if (live === c.__live) return;
    c.__live = live;
    if (live) {
      c.__run = c.__started;
      this.callHook(c, HOOK.onEnable);
      if (!c.__started && !c.__queued && c.__live) {
        c.__queued = true;
        this.startQueue.push(c);
      }
    } else {
      c.__run = false;
      this.callHook(c, HOOK.onDisable);
    }
  }

  private flushStart(): void {
    const q = this.startQueue;
    for (let i = 0; i < q.count; i++) {
      const c = q.at(i);
      c.__queued = false;
      if (!c.__live || c.__started || c.__dead) continue;
      c.__started = true;
      c.__run = true;
      this.callHook(c, HOOK.start);
    }
    q.clear();
  }

  // ------------------------------------------------------------------ hooks and errors

  /** Calls a lifecycle hook if the class implements it. Errors disable the component and become diagnostics. */
  callHook(c: Component, hook: number): void {
    if ((c.__info.mask & hook) === 0) return;
    try {
      switch (hook) {
        case HOOK.awake:
          c.awake!();
          break;
        case HOOK.start:
          c.start!();
          break;
        case HOOK.onEnable:
          c.onEnable!();
          break;
        case HOOK.onDisable:
          c.onDisable!();
          break;
        case HOOK.onDestroy:
          c.onDestroy!();
          break;
      }
    } catch (e) {
      this.fail(c, HOOK_NAMES[31 - Math.clz32(hook)]!, e);
    }
  }

  /** Records a thrown error as a diagnostic and disables the component that threw it. */
  fail(c: Component, hook: string, error: unknown): void {
    const name = c.__info.name;
    let d: CoreDiagnostic;
    if (error instanceof RequireError) {
      d = { ...error.diagnostic, component: name, nodeId: c.node.id };
    } else {
      const err = error instanceof Error ? error : new Error(String(error));
      const rawStack = withEngineFrame(err, c.constructor);
      const stack = this.sourceMaps === null ? rawStack : this.sourceMaps.map(rawStack);
      const pos = this.sourceMaps === null ? null : this.sourceMaps.firstPosition(rawStack);
      d = {
        severity: "error",
        code: "core/script-error",
        message: `${name}.${hook} threw: ${err.message}`,
        span: pos === null ? ZERO_SPAN : { line: pos.line, col: pos.col, len: 1 },
        hint: `\`${name}\` on \`${c.node.id}\` was disabled; fix the error and save to reload it`,
        component: name,
        nodeId: c.node.id,
        stack,
      };
    }
    this.report(d);
    if (!c.__failing) {
      c.__failing = true;
      c.__enabled = false;
      this.refreshLive(c);
      c.__failing = false;
    }
  }

  /** Builds the diagnostic of a missing `require`. */
  missingComponent(node: SceneNode, type: Ctor<Component>, requester?: Component): Diagnostic {
    const needed = this.registryRef?.nameOf(type as ComponentClass) ?? (type as { name?: string }).name ?? "component";
    const who = requester !== undefined ? `\`${requester.__info.name}\`` : "a script";
    return {
      severity: "error",
      code: "core/missing-component",
      message: `${who} needs \`${needed}\` on node \`${node.id}\`, but it is missing`,
      span: ZERO_SPAN,
      hint: `add a ${needed} component to \`${node.id}\``,
    };
  }

  /** Records a diagnostic. Only the newest {@link MAX_DIAGNOSTICS} are kept. */
  report(d: CoreDiagnostic): void {
    if (this.diagnostics.length >= MAX_DIAGNOSTICS) {
      this.diagnostics.shift();
      this.droppedDiagnostics++;
    }
    this.diagnostics.push(d);
    if (this.onDiagnostic !== null) this.onDiagnostic(d);
  }

  // ------------------------------------------------------------------ frame

  /**
   * Advances the scene by `rawDt` seconds of real time: fixed steps, `update`, machines,
   * timelines, bindings, `lateUpdate`, then deferred destroys. Render afterwards.
   *
   * @example
   * scene.advance(1 / 60);
   */
  advance(rawDt: number): void {
    if (this.disposed) return;
    setActiveInput(this.input);
    // In the common case the caller's own number is passed on untouched, so no new number object is made.
    const dt = this.time.scale === 1 && rawDt > 0 && rawDt <= this.stepper.maxFrame ? rawDt : this.stepper.clamp(rawDt) * this.time.scale;
    this.time.advance(dt);
    this.input.sample();
    this.applyEdits();
    this.flushStart();

    const steps = this.stepper.advance(dt);
    for (let s = 0; s < steps; s++) {
      this.runList(LIST.fixed, FIXED_DT);
      if (this.physics !== null) this.physics.step(FIXED_DT);
      this.flushCollisions();
      this.flushStart();
    }

    this.runList(LIST.update, dt);
    this.tickMachines();
    this.tickPlaybacks();
    updateBindings(this.bindings);
    this.runList(LIST.late, dt);
    this.flushDestroy();
    this.dispatcher.maybeCompact();
  }

  private runList(which: number, dt: number): void {
    const list = this.dispatcher.lists[which]!;
    const n = list.length;
    if (this.dev) {
      for (let i = 0; i < n; i++) {
        const c = list[i]!;
        if (!c.__run) continue;
        try {
          if (which === LIST.update) c.update!(dt);
          else if (which === LIST.fixed) c.fixedUpdate!(dt);
          else c.lateUpdate!(dt);
        } catch (e) {
          this.fail(c, which === LIST.update ? "update" : which === LIST.fixed ? "fixedUpdate" : "lateUpdate", e);
        }
      }
    } else if (which === LIST.update) {
      for (let i = 0; i < n; i++) {
        const c = list[i]!;
        if (c.__run) c.update!(dt);
      }
    } else if (which === LIST.fixed) {
      for (let i = 0; i < n; i++) {
        const c = list[i]!;
        if (c.__run) c.fixedUpdate!(dt);
      }
    } else {
      for (let i = 0; i < n; i++) {
        const c = list[i]!;
        if (c.__run) c.lateUpdate!(dt);
      }
    }
  }

  private tickMachines(): void {
    const now = this.time.now | 0;
    for (let i = 0; i < this.machines.length; i++) this.machines[i]!.tick(now);
    for (let i = 0; i < this.viewModelList.length; i++) this.viewModelList[i]!.clearTriggers();
  }

  private tickPlaybacks(): void {
    const now = this.time.now | 0;
    for (let i = 0; i < this.playbacks.length; i++) {
      const p = this.playbacks[i]!;
      applyTimeline(p.tl, now - p.start, false);
    }
  }

  /**
   * Evaluates machines, standalone timelines and bindings once without advancing time.
   * Loading calls it so the first rendered frame already shows the initial state and bound values.
   */
  settle(): void {
    this.tickMachines();
    this.tickPlaybacks();
    updateBindings(this.bindings);
  }

  /**
   * Applies the pending field edits (`setField`) and evaluates machines, timelines and bindings once, without advancing
   * time. An editor calls it to show a change in a paused scene.
   */
  refresh(): void {
    this.applyEdits();
    this.flushStart();
    this.settle();
  }

  /** Makes `node` the scene camera and gives it the artboard size. The default camera is removed. */
  adoptCamera(node: SceneNode): void {
    const old = this.camera;
    node.width = this.width;
    node.height = this.height;
    if (old === node) return;
    this.camera = node;
    if (this.nodes[old.slot] === old) this.freeNodes(old);
  }
  /** Re-asserts the bound value of `node.prop` after a timeline stopped writing it. */
  readonly onTimelineRestore = (tl: Timeline): void => {
    for (let i = 0; i < tl.tracks.length; i++) {
      const t = tl.tracks[i]!;
      invalidateBindings(this.bindings, t.node, t.prop.name);
    }
  };

  // ------------------------------------------------------------------ collisions

  /**
   * Queues a contact event for delivery right after the physics step. `target` receives the
   * callback; `other` and `body` describe what it touched, `nx, ny` is the normal pointing
   * away from `other` and `px, py` the contact point in artboard px. Used by `@griddle/physics`.
   *
   * @example
   * scene.pushCollision(COLLISION.enter, a, b, bodyOfB, 0, -1, 12, 54);
   */
  pushCollision(kind: number, target: SceneNode, other: SceneNode, body: PhysicsBody, nx: number, ny: number, px = 0, py = 0): void {
    const i = this.collisionCount++;
    let ev = this.collisionPool[i];
    if (ev === undefined) {
      ev = { node: other, body, normal: { x: 0, y: 0 }, point: { x: 0, y: 0 } };
      this.collisionPool.push(ev);
      this.collisionKinds.push(0);
      this.collisionTargets.push(target);
    }
    ev.node = other;
    ev.body = body;
    ev.normal.x = nx;
    ev.normal.y = ny;
    ev.point.x = px;
    ev.point.y = py;
    this.collisionKinds[i] = kind;
    this.collisionTargets[i] = target;
  }

  private flushCollisions(): void {
    // Callbacks may push more events (a destroy-and-spawn chain), so re-read the count.
    for (let i = 0; i < this.collisionCount; i++) {
      const kind = this.collisionKinds[i]!;
      const hook = COLLISION_HOOKS[kind]!;
      const target = this.collisionTargets[i]!;
      const ev = this.collisionPool[i]!;
      const comps = target.components;
      for (let k = 0; k < comps.length; k++) {
        const c = comps[k]!;
        if (!c.__run || (c.__info.mask & hook) === 0) continue;
        try {
          switch (kind) {
            case COLLISION.enter:
              c.onCollisionEnter!(ev);
              break;
            case COLLISION.exit:
              c.onCollisionExit!(ev);
              break;
            case COLLISION.triggerEnter:
              c.onTriggerEnter!(ev);
              break;
            default:
              c.onTriggerExit!(ev);
          }
        } catch (e) {
          this.fail(c, COLLISION_NAMES[kind]!, e);
        }
      }
    }
    this.collisionCount = 0;
  }

  // ------------------------------------------------------------------ field edits

  /**
   * Queues a field edit from the inspector. It is applied at the start of the next frame, so
   * a running scene picks it up without restarting.
   *
   * @example
   * scene.setField(player, "speed", { t: "num", v: 80 });
   */
  setField(c: Component, key: string, value: Value): void {
    this.edits.push({ c, key, value });
  }

  private applyEdits(): void {
    if (this.edits.length === 0) return;
    for (const e of this.edits) {
      const fs = e.c.__info.schema.fields.find((f) => f.key === e.key);
      if (fs === undefined || e.c.__dead) continue;
      const rec = e.c as unknown as Record<string, unknown>;
      rec[e.key] = liveFromValue(e.value, fs, rec[e.key]);
      if (e.c.__unresolved !== null) delete e.c.__unresolved[e.key];
      resolveRefs(this, e.c);
    }
    this.edits.length = 0;
  }

  // ------------------------------------------------------------------ destroy

  /** Implementation of `node.destroy()`: flags the node and frees it at the end of the frame. */
  queueDestroy(node: SceneNode): void {
    if (node === this.root || node === this.camera || node.pooled) return;
    const f = this.flags[node.slot]!;
    if ((f & NF.destroying) !== 0) return;
    this.flags[node.slot] = f | NF.destroying;
    this.destroyQueue.push(node);
  }

  private inPooledSubtree(node: SceneNode): boolean {
    for (let n: SceneNode | null = node; n !== null; n = n.parent) if (n.pooled) return true;
    return false;
  }

  /** Frees everything queued with `destroy()`. `advance` does it at the end of each frame. */
  flushDestroy(): void {
    const q = this.destroyQueue;
    for (let i = 0; i < q.count; i++) {
      const node = q.at(i);
      if (this.nodes[node.slot] !== node || this.inPooledSubtree(node)) {
        this.flags[node.slot] = this.flags[node.slot]! & ~NF.destroying;
        continue;
      }
      this.teardown(node);
    }
    q.clear();
  }

  /** Disables and destroys a subtree's components, then pools or frees its nodes. */
  teardown(node: SceneNode): void {
    // Mark that a prefab instance lost a part on its own, so it is freed instead of pooled.
    if (node.owner === null) {
      for (let p = node.parent; p !== null; p = p.parent) {
        if (p.owner !== null) {
          p.broken = true;
          break;
        }
      }
    }
    this.setNodeActive(node, false);
    this.destroyNodes(node);
    this.flags[node.slot] = this.flags[node.slot]! & ~NF.destroying;
    if (node.owner !== null && !node.broken && node.owner.release(node)) return;
    this.freeNodes(node);
  }

  private destroyNodes(node: SceneNode): void {
    const comps = node.components;
    for (let i = 0; i < comps.length; i++) this.destroyComponent(comps[i]!);
    const kids = node.children;
    for (let i = 0; i < kids.length; i++) this.destroyNodes(kids[i]!);
  }

  private freeNodes(node: SceneNode): void {
    const kids = node.children;
    for (let i = kids.length - 1; i >= 0; i--) this.freeNodes(kids[i]!);
    for (let i = 0; i < node.components.length; i++) this.dispatcher.retire(node.components[i]!);
    if (node.bound !== null) {
      for (let i = this.bindings.length - 1; i >= 0; i--) if (this.bindings[i]!.node === node) this.bindings.splice(i, 1);
    }
    if (this.ids.get(node.id) === node) this.ids.delete(node.id);
    if (node.parent !== null) {
      removeItem(node.parent.children, node);
      node.parent = null;
    }
    this.nodes[node.slot] = null;
    this.flags[node.slot] = 0;
    this.freeSlots.push(node.slot);
  }

  /** Stops the scene: every component gets `onDisable` and `onDestroy`, and `advance` does nothing afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.flushDestroy();
    this.setNodeActive(this.root, false);
    this.destroyNodes(this.root);
    this.disposed = true;
  }
}

/**
 * The stack of an error. Engines that leave the position of evaluated code out of `stack` (Safari) still put `line` and `column`
 * on the error. The module that defined the component class says where the code came from (`__sourceURL`, set by whoever
 * evaluated it), and that makes a frame the source maps can find.
 */
function withEngineFrame(err: Error, owner: unknown): string {
  const stack = err.stack ?? "";
  const at = err as Error & { sourceURL?: unknown; line?: unknown; column?: unknown };
  const url = typeof at.sourceURL === "string" ? at.sourceURL : (owner as { __sourceURL?: unknown } | null)?.__sourceURL;
  if (typeof url !== "string" || typeof at.line !== "number" || typeof at.column !== "number") return stack;
  const frame = `${url}:${at.line}:${at.column}`;
  return stack.includes(frame) ? stack : `@${frame}\n${stack}`;
}
