/**
 * `mount()` and the {@link Player}.
 *
 * ```
 * mount -> load bundle -> choose artboard -> import what the scene uses (fx components, physics, scripts, a11y)
 *       -> build the scene (+ Rapier when it has physics) -> render assets -> backend -> a11y -> loop
 * ```
 *
 * The frame is `scene.advance(dt)`, `a11y.update()`, then one render, from a loop that pauses while the page is hidden. Nothing in
 * it allocates in steady state (`alloc.test.ts`).
 */
import type { A11y, A11yOptions } from "@griddle/a11y/attach";
import type { A11ySettings, PauseHost } from "@griddle/a11y";
import { RuntimeRegistry, loadScene, type CoreDiagnostic, type EventTargetLike, type Scene, type ViewModelInstance } from "@griddle/core";
import { diag, normalizeScriptPath, ZERO_SPAN, type ComponentSchema, type Diagnostic } from "@griddle/lang";
import type { RapierLoader } from "@griddle/physics";
import { RenderAssets, SceneRenderer, type Backend, type BackendChoice, type BackendKind, type PostPass } from "@griddle/render";
import type { ArtboardInfo, GriddleBundle } from "./bundle";
import { builtinLoader, chunk, loadA11y, loadFxState, loadPhysics } from "./chunks";
import { FIT_MODES, planFit, type FitMode, type FitPlan } from "./fit";
import { FrameLoop, type FrameTarget } from "./frame-loop";
import { boxOf, browserHost, type PlayerHost } from "./host";
import { load, type LoadInput, type LoadOptions } from "./load";
import type { ScriptModules } from "./source";

/** How long a lost WebGL2 context may take to come back before the player switches to Canvas2D. */
export const CONTEXT_GRACE_MS = 3000;

/** The fixed step `step()` advances by, in seconds. */
const STEP = 1 / 60;
const NO_PASSES: readonly PostPass[] = [];

/**
 * Typings of a project's view models for `player.data(name)`. The default is loose; the exporter generates a precise one.
 *
 * @example
 * type Hud = { Player: { hp: number; score: number; name: string; isHurt(): void } };
 * const player = await mount<Hud>(el, bundle);
 * player.data("Player").hp = 50; // a number, checked
 */
export type ViewModelTypes = Record<string, Record<string, unknown>>;

/** Accessibility options. `true` (the default) uses the defaults, `false` leaves the package out of the page entirely. */
export type A11yMountOptions = Partial<Omit<A11yOptions, "scene" | "assets" | "backend" | "canvas" | "renderer" | "pause" | "gameId">> & {
  /** Names the saved settings (`griddle:<gameId>:settings`). Default: the artboard's name. */
  gameId?: string;
};

/** Options of {@link mount}. */
export interface MountOptions extends LoadOptions {
  /** The artboard to run. Default: the first one. */
  artboard?: string;
  /** `"auto"` (default) prefers WebGL2 and falls back to Canvas2D. */
  backend?: BackendChoice;
  /** `"integer"` (default), `"contain"` or `"fixed"`. All three use whole-number scales. */
  fit?: FitMode;
  /** The scale of `fit: "fixed"`. Default 1. */
  scale?: number;
  /** Start the loop right away. Default `true`; with `false` the first frame is drawn and `play()` starts it. */
  autoplay?: boolean;
  /** The accessibility layer. Default `true`. */
  a11y?: boolean | A11yMountOptions;
  /** Listen for keyboard, pointer and gamepad input. Default `true`. */
  input?: boolean;
  /** Run hooks inside try/catch so one failing script cannot stop the frame. Default: true for `.grd` source, false for a bundle. */
  dev?: boolean;
  /** Starting values of view model properties: `{ Player: { hp: 50 } }`. Unknown names are reported and ignored. */
  data?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** Replaces how Rapier is loaded (host the wasm yourself). */
  physics?: { loader?: RapierLoader };
  /** The platform (timers, canvas, backends). Missing members come from the page. */
  host?: Partial<PlayerHost>;
  /** Cancels the mount: when it fires before the player is ready, everything made so far is released and the result is `ok: false`. */
  signal?: AbortSignal;
}

/** What a player reports. */
export interface PlayerEvents {
  /** A state machine entered a state. */
  state: (e: { machine: string; state: string }) => void;
  /** A script called `scene.emit(name, payload)`. */
  event: (name: string, payload: unknown) => void;
  /** A script or the engine reported a problem. */
  diagnostic: (d: CoreDiagnostic) => void;
  /** A button or checkbox was operated (pointer, keyboard, screen reader or switch). The node's id. */
  activate: (node: string) => void;
  /** The player switched to another artboard (`switchArtboard`, a script, or a state's `goto`). */
  artboard: (name: string) => void;
}

/** What {@link tryMount} returns. */
export type MountResult<VM extends ViewModelTypes = ViewModelTypes> = { ok: true; player: Player<VM>; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[] };

/** Thrown by {@link mount} when the player could not be made. `diagnostics` says why. */
export class MountError extends Error {
  constructor(readonly diagnostics: readonly Diagnostic[]) {
    super(diagnostics.length === 0 ? "mount failed" : `mount failed: ${diagnostics[0]!.message}`);
    this.name = "MountError";
  }
}

type Module = Readonly<Record<string, unknown>>;

const isCanvas = (el: Element): el is HTMLCanvasElement => typeof (el as HTMLCanvasElement).getContext === "function";
const fail = (code: string, message: string, hint?: string): Diagnostic => diag("error", code, message, ZERO_SPAN, hint);
const warn = (code: string, message: string, hint?: string): Diagnostic => diag("warning", code, message, ZERO_SPAN, hint);
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Everything `tryMount` hands to the player once it exists. */
interface Parts {
  target: HTMLElement;
  bundle: GriddleBundle;
  registry: RuntimeRegistry;
  info: ArtboardInfo;
  scene: Scene;
  assets: RenderAssets;
  renderer: SceneRenderer;
  fx: { passes(): readonly PostPass[] } | null;
  a11yModule: typeof import("@griddle/a11y/attach") | null;
  physics: { dispose(): void } | null;
  options: MountOptions;
  host: PlayerHost;
  diagnostics: Diagnostic[];
}

/**
 * A running scene on a canvas. Make one with {@link mount}.
 *
 * @example
 * const player = await mount(document.getElementById("hud")!, bundle, { artboard: "Hud" });
 * player.data("Player").hp = 50;
 * player.on("state", ({ machine, state }) => console.log(machine, state));
 * player.destroy();
 */
export class Player<VM extends ViewModelTypes = ViewModelTypes> {
  #p: Parts;
  readonly #host: PlayerHost;
  #scene: Scene;
  #renderer: SceneRenderer;
  /** An artboard asked for by a script or a `goto` state; switched to after the frame. */
  #pendingSwitch: string | null = null;
  #switching = false;
  readonly #loop: FrameLoop;
  readonly #listeners: { [K in keyof PlayerEvents]: PlayerEvents[K][] } = { state: [], event: [], diagnostic: [], activate: [], artboard: [] };
  readonly #stops: (() => void)[] = [];
  readonly #triggers = new Map<string, { vm: ViewModelInstance; index: number }>();
  readonly #pauseHost: PauseHost;
  readonly #fixedScale: number;
  readonly #fit: FitMode;

  #canvas: HTMLCanvasElement;
  #owned: boolean;
  #container: HTMLElement | null;
  #backend: Backend | null = null;
  #a11y: A11y | null = null;
  #settings: A11ySettings | null = null;
  #detachInput: (() => void) | null = null;
  #stopResize: (() => void) | null = null;
  #lostTimer = -1;
  #destroyed = false;
  #scale = 1;
  #dpr = 1;
  #cssW = -1;
  #cssH = -1;
  #viewW = 0;
  #viewH = 0;
  #plan: FitPlan | null = null;
  #hostDiagnostics: Diagnostic[];

  /** @internal Use {@link mount}. */
  constructor(parts: Parts, canvas: HTMLCanvasElement, owned: boolean) {
    this.#p = parts;
    this.#host = parts.host;
    this.#scene = parts.scene;
    this.#renderer = parts.renderer;
    this.#hostDiagnostics = parts.diagnostics;
    this.#canvas = canvas;
    this.#owned = owned;
    this.#container = isCanvas(parts.target) ? parts.target.parentElement : parts.target;
    this.#fit = parts.options.fit !== undefined && FIT_MODES.includes(parts.options.fit) ? parts.options.fit : "integer";
    this.#fixedScale = parts.options.scale ?? 1;
    const target: FrameTarget = { advance: (dt) => this.#advance(dt), render: () => this.#draw() };
    const loop = new FrameLoop(target, parts.host.loop, parts.host.visibility);
    this.#loop = loop;
    this.#pauseHost = {
      get paused(): boolean {
        return !loop.running;
      },
      pause: () => this.pause(),
      resume: () => this.play(),
    };

    this.#hookScene(parts.scene);
  }

  #hookScene(scene: Scene): void {
    scene.onStateChange = (machine, state) => this.#emitState(machine, state);
    scene.onEvent = (name, payload) => this.#emitEvent(name, payload);
    scene.onDiagnostic = (d) => this.#emitDiagnostic(d);
    // Scripts and `goto` states ask during a frame; the scene must not be replaced under its own feet.
    scene.onSwitch = (name) => {
      this.#pendingSwitch = name;
    };
  }

  /** The names of the project's artboards. */
  get artboards(): string[] {
    return this.#p.bundle.artboards.map((a) => a.name);
  }

  /**
   * Shows another artboard of the project in the same canvas (a menu to a settings screen). The old artboard's scene, its
   * data and its machines are discarded; the new one starts fresh, with the same backend, settings and listeners. Resolves
   * true when it switched, false for an unknown name (reported as a diagnostic) or a destroyed player.
   *
   * @example
   * await player.switchArtboard("Settings");
   */
  async switchArtboard(name: string): Promise<boolean> {
    if (this.#destroyed || this.#switching) return false;
    const p = this.#p;
    const info = p.bundle.artboards.find((a) => a.name === name);
    if (info === undefined) {
      const names = p.bundle.artboards.map((a) => a.name).join(", ");
      this.#emitDiagnostic({ severity: "error", code: "runtime/unknown-artboard", message: `the project has no artboard called \`${name}\``, hint: `artboards: ${names}` } as never);
      return false;
    }
    if (info.name === p.info.name) return true;
    this.#switching = true;
    try {
      const diagnostics: Diagnostic[] = [];
      const built = await buildArtboard(p.bundle, info, p.options, p.registry, diagnostics, p.assets);
      if (this.#destroyed) {
        built.physics?.dispose();
        built.scene.dispose();
        return false;
      }
      const wasRunning = this.#loop.running;
      this.#loop.stop();
      // Release what is bound to the old scene; the backend and the uploaded assets stay.
      this.#detachInput?.();
      this.#detachInput = null;
      this.#a11y?.dispose();
      this.#a11y = null;
      const old = this.#scene;
      old.onStateChange = null;
      old.onEvent = null;
      old.onDiagnostic = null;
      old.onSwitch = null;
      old.nodeInputs = null;
      p.physics?.dispose();
      old.dispose();
      this.#triggers.clear();
      this.#p = { ...p, info, scene: built.scene, renderer: built.renderer, fx: built.fx, physics: built.physics };
      this.#scene = built.scene;
      this.#renderer = built.renderer;
      this.#hookScene(built.scene);
      for (const d of diagnostics) this.#hostDiagnostics.push(d);
      if (this.#backend !== null) this.#attachScene(this.#backend);
      this.#cssW = -1;
      this.#cssH = -1;
      this.#plan = null;
      this.#relayout();
      (this.#a11y as A11y | null)?.update(); // attachScene made a new one
      this.#draw();
      for (const fn of [...this.#listeners.artboard]) fn(info.name);
      if (wasRunning) this.play();
      return true;
    } finally {
      this.#switching = false;
    }
  }

  // ------------------------------------------------------------------ public API

  /**
   * A view model's data object. Reading and writing its properties is how the page and scripts talk: a write is clamped to
   * the declared range, bumps the property's version (so only bindings that read it recompute) and allocates nothing.
   * A `trigger` property is a function. Throws a `RangeError` for a name the project does not declare.
   *
   * @example
   * player.data("Player").hp = 50;
   * player.data("Player").isHurt();
   */
  data<N extends keyof VM & string>(name: N): VM[N] {
    const vm = this.#scene.viewModels.get(name);
    if (vm === undefined) {
      const known = [...this.#scene.viewModels.keys()].join(", ") || "(none)";
      throw new RangeError(`no view model called \`${name}\`; this project has: ${known}`);
    }
    return vm.data as VM[N];
  }

  /**
   * Writes view model values in one call: `player.setData({ Player: { hp: 50 } })`. See {@link applyData} for how names and
   * strings are read. Unknown names are reported in `diagnostics` and ignored.
   */
  setData(data: NonNullable<MountOptions["data"]>): void {
    applyData(this.#scene, data, this.#hostDiagnostics);
  }

  /**
   * Fires a trigger, `"Player.isHurt"`. Returns false (and reports a diagnostic) when the path is not a trigger.
   *
   * @example
   * player.fire("Player.isHurt");
   */
  fire(path: string): boolean {
    // A path is split once; after that firing it is a map lookup and a flag write, so a page can fire every frame.
    let target = this.#triggers.get(path);
    if (target === undefined) {
      const dot = path.indexOf(".");
      const vm = dot < 0 ? undefined : this.#scene.viewModels.get(path.slice(0, dot));
      const index = vm === undefined ? -1 : vm.indexOf(path.slice(dot + 1));
      if (vm === undefined || index < 0 || vm.props[index]!.type !== "trigger") {
        this.#scene.report({ severity: "warning", code: "core/unknown-path", message: `\`${path}\` is not a trigger of a view model, so \`fire\` did nothing`, span: ZERO_SPAN, hint: "use `ViewModel.trigger`, as declared with `name: trigger`" });
        return false;
      }
      target = { vm, index };
      this.#triggers.set(path, target);
    }
    target.vm.fire(target.index);
    return true;
  }

  /**
   * Listens to the player. Returns the function that stops listening.
   *
   * @example
   * const stop = player.on("state", ({ machine, state }) => console.log(machine, state));
   */
  on<K extends keyof PlayerEvents>(type: K, fn: PlayerEvents[K]): () => void {
    const list = this.#listeners[type] as PlayerEvents[K][];
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  /** Starts (or resumes) the loop. */
  play(): void {
    if (this.#destroyed) return;
    this.#loop.start();
  }

  /** Stops the loop. The last frame stays on screen. */
  pause(): void {
    if (this.#destroyed) return;
    this.#loop.stop();
  }

  /**
   * Draws the scene as it is now without advancing time: applies the pending field edits (`scene.setField`), evaluates
   * bindings and machines once, and renders. An editor calls it after it changed a node or a field of a paused scene.
   *
   * @example
   * player.scene.find("ghost")!.x = 12;
   * player.redraw();
   */
  redraw(): void {
    if (this.#destroyed) return;
    this.#scene.refresh();
    this.#a11y?.update();
    this.#draw();
  }

  /**
   * Draws the scene exactly as its nodes are now: no machines, timelines or bindings are evaluated first (unlike {@link redraw}).
   * An editor calls it after it wrote node properties itself, such as the pose of a timeline at the frame under the playhead,
   * which a machine would overwrite.
   *
   * @example
   * scrubTimeline(player.scene, "idle_float", 4);
   * player.present();
   */
  present(): void {
    if (this.#destroyed) return;
    this.#a11y?.update();
    this.#draw();
  }

  /**
   * Pauses, then advances exactly one fixed step (1/60 s) and draws it.
   *
   * @example
   * player.pause();
   * player.step();
   */
  step(): void {
    if (this.#destroyed) return;
    this.#loop.stop();
    this.#advance(STEP);
    this.#draw();
  }

  /**
   * Stops the loop and releases the GPU resources, the physics world, the listeners and the accessibility mirror. A canvas the
   * player made is removed; one you passed stays in the page. Safe to call twice.
   */
  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#loop.stop();
    if (this.#lostTimer >= 0) this.#host.clearTimeout(this.#lostTimer);
    this.#lostTimer = -1;
    this.#stopResize?.();
    this.#stopResize = null;
    this.#detachOutput();
    this.#p.physics?.dispose();
    this.#scene.dispose();
    this.#scene.onStateChange = null;
    this.#scene.onEvent = null;
    this.#scene.onDiagnostic = null;
    this.#scene.nodeInputs = null;
    for (const stop of this.#stops) stop();
    this.#stops.length = 0;
    for (const k of Object.keys(this.#listeners) as (keyof PlayerEvents)[]) this.#listeners[k].length = 0;
    if (this.#owned) this.#canvas.remove();
  }

  /** The accessibility and game settings (remapping, speed, high contrast, reduced motion), or `null` when `a11y` is off. */
  get settings(): A11ySettings | null {
    return this.#settings;
  }

  /** The output canvas. It changes if a lost WebGL2 context forced a switch to Canvas2D. */
  get canvas(): HTMLCanvasElement {
    return this.#canvas;
  }

  /** `"webgl2"` or `"canvas2d"`. */
  get kind(): BackendKind {
    return this.#backend?.kind ?? "canvas2d";
  }

  /** The integer scale now in use. */
  get scale(): number {
    return this.#scale;
  }

  /** True while frames are scheduled. */
  get playing(): boolean {
    return this.#loop.ticking;
  }

  /** The scene, for tools and tests. */
  get scene(): Scene {
    return this.#scene;
  }

  /** The render assets: `assets.applyPreset(player.backend, preset)` re-colors the scene with one palette upload. */
  get assets(): RenderAssets {
    return this.#p.assets;
  }

  /** The backend that draws (with the focus ring when accessibility is on). */
  get backend(): Backend {
    return this.#a11y?.backend ?? this.#backend!;
  }

  /** Problems from loading and mounting, then the scene's own, oldest first. */
  get diagnostics(): readonly Diagnostic[] {
    return [...this.#hostDiagnostics, ...this.#scene.diagnostics];
  }

  /** Name of the artboard that runs. */
  get artboard(): string {
    return this.#p.info.name;
  }

  // ------------------------------------------------------------------ internals

  /** @internal Called once by `tryMount` after the constructor. */
  _start(): void {
    this.#attachOutput(this.#p.options.backend ?? "auto");
    this.#stopResize = this.#host.observeResize(this.#container ?? this.#canvas, () => this.#relayout());
    if (this.#a11y !== null) this.#a11y.update();
    this.#draw();
    if (this.#p.options.autoplay !== false) this.play();
  }

  #emitState(machine: string, state: string): void {
    const list = this.#listeners.state;
    if (list.length === 0) return;
    const e = { machine, state };
    for (const fn of [...list]) fn(e);
  }

  #emitEvent(name: string, payload: unknown): void {
    for (const fn of [...this.#listeners.event]) fn(name, payload);
  }

  #emitDiagnostic(d: CoreDiagnostic): void {
    for (const fn of [...this.#listeners.diagnostic]) fn(d);
  }

  #advance(dt: number): void {
    this.#scene.advance(dt);
    if (this.#pendingSwitch !== null) {
      const name = this.#pendingSwitch;
      this.#pendingSwitch = null;
      void this.switchArtboard(name);
    }
    this.#a11y?.update();
    // A script or a `Camera` component can change the view size; the whole-number scale follows.
    const cam = this.#scene.camera.slot;
    const vw = this.#scene.pw[cam]! | 0;
    const vh = this.#scene.ph[cam]! | 0;
    if (vw !== this.#viewW || vh !== this.#viewH) this.#relayout();
  }

  #draw(): void {
    const view = this.#a11y !== null ? this.#a11y.backend : this.#backend;
    if (view === null) return;
    const fx = this.#p.fx;
    this.#renderer.render(view, this.#scene, fx === null ? NO_PASSES : fx.passes(), this.#scale);
  }

  /** The artboard's size on screen: the camera node's, which is the artboard's unless a `Camera` component says otherwise. */
  #viewSize(): { w: number; h: number } {
    const cam = this.#scene.camera.slot;
    const vw = this.#scene.pw[cam]! | 0;
    const vh = this.#scene.ph[cam]! | 0;
    this.#viewW = vw;
    this.#viewH = vh;
    return { w: vw > 0 ? vw : this.#scene.width, h: vh > 0 ? vh : this.#scene.height };
  }

  /** Sizes the canvas for the container and tells the backend and the accessibility mirror. Does nothing when nothing changed. */
  #relayout(): void {
    const backend = this.#backend;
    if (this.#destroyed || backend === null) return;
    const { w, h } = this.#viewSize();
    const box = this.#container === null ? { w: 0, h: 0 } : boxOf(this.#container);
    const dpr = this.#host.devicePixelRatio();
    const plan = planFit(this.#fit, box.w, box.h, dpr, w, h, this.#fixedScale);
    const same = this.#plan !== null && plan.cssW === this.#cssW && plan.cssH === this.#cssH && dpr === this.#dpr && plan.scale === this.#scale;
    this.#plan = plan;
    this.#scale = plan.scale;
    if (same) return;
    this.#cssW = plan.cssW;
    this.#cssH = plan.cssH;
    this.#dpr = dpr;
    backend.resize(plan.cssW, plan.cssH, dpr);
    this.#a11y?.setLayout(plan.layout, dpr);
    // Resizing a canvas clears it, and a paused player has no next frame to fill it again or to move the mirror.
    if (!this.#loop.ticking) {
      this.#a11y?.update();
      this.#draw();
    }
  }

  /** Makes the backend for the current canvas and everything that hangs on it: accessibility, input, layout. */
  #attachOutput(choice: BackendChoice): void {
    const p = this.#p;
    const canvas = this.#canvas;
    const backend = this.#host.createBackend(canvas, choice, {
      onContextLost: () => this.#onContextLost(),
      onContextRestored: () => this.#onContextRestored(),
    });
    if (backend.kind === "webgl2" && (backend.contextLost || isReleasedContext(canvas))) {
      backend.dispose();
      throw new MountError([fail("runtime/canvas-reused", "this canvas had a WebGL2 context that a previous player gave back, and a canvas cannot get another", "pass a container element instead: the player then makes a fresh canvas each time")]);
    }
    this.#backend = backend;
    p.assets.upload(backend);
    this.#cssW = -1;
    this.#cssH = -1;
    this.#plan = null;
    this.#attachScene(backend);
    this.#relayout();
  }

  /** Binds the scene to the output: the accessibility layer and the input. */
  #attachScene(backend: Backend): void {
    const p = this.#p;
    const canvas = this.#canvas;
    const o = p.options;
    const a11yOption = o.a11y ?? true;
    if (a11yOption !== false && p.a11yModule !== null) {
      const extra: A11yMountOptions = a11yOption === true ? {} : a11yOption;
      const { gameId, ...rest } = extra;
      const dom = browserCanvasOf(canvas);
      const a11y = p.a11yModule.attachA11y({
        ...rest,
        scene: p.scene,
        assets: p.assets,
        backend,
        canvas: dom,
        renderer: p.renderer,
        gameId: gameId ?? p.info.name,
        label: rest.label ?? p.info.label,
        pause: this.#pauseHost,
        ...(this.#settings === null ? {} : { settings: this.#settings }),
      });
      this.#a11y = a11y;
      this.#settings = a11y.settings;
      p.scene.nodeInputs = a11y.inputs;
      a11y.on("activate", (node) => {
        for (const fn of [...this.#listeners.activate]) fn(node.id);
      });
    } else if (o.input !== false) {
      // Without the accessibility layer nothing else makes the canvas focusable, and keys go to the focused element.
      if (canvas.tabIndex < 0) canvas.tabIndex = 0;
    }

    if (o.input !== false) {
      const target: EventTargetLike | null = this.#host.inputTarget(canvas);
      if (target !== null) {
        const wrapped = this.#a11y !== null ? this.#a11y.inputTarget(target) : target;
        this.#detachInput = p.scene.input.attach(wrapped, { mapPointer: (x, y, out) => this.#mapPointer(x, y, out) });
      }
    }
  }

  /** Releases what `#attachOutput` made. The scene, assets and renderer stay. */
  #detachOutput(): void {
    this.#detachInput?.();
    this.#detachInput = null;
    this.#a11y?.dispose();
    this.#a11y = null;
    this.#scene.nodeInputs = null;
    this.#backend?.dispose();
    this.#backend = null;
  }

  /** Client coordinates to artboard pixels, through the canvas box and the integer layout. */
  #mapPointer(clientX: number, clientY: number, out: { x: number; y: number }): void {
    const c = this.#canvas;
    const r = c.getBoundingClientRect();
    const plan = this.#plan;
    if (plan === null || r.width <= 0 || r.height <= 0) {
      out.x = clientX;
      out.y = clientY;
      return;
    }
    const bx = (clientX - r.left) * (c.width / r.width);
    const by = (clientY - r.top) * (c.height / r.height);
    out.x = (bx - plan.layout.offsetX) / plan.scale;
    out.y = (by - plan.layout.offsetY) / plan.scale;
  }

  #onContextLost(): void {
    if (this.#destroyed || this.#lostTimer >= 0) return;
    this.#lostTimer = this.#host.setTimeout(() => {
      this.#lostTimer = -1;
      this.#fallBack();
    }, CONTEXT_GRACE_MS);
  }

  #onContextRestored(): void {
    if (this.#lostTimer >= 0) this.#host.clearTimeout(this.#lostTimer);
    this.#lostTimer = -1;
    if (!this.#loop.ticking) this.#draw();
  }

  /** The WebGL2 context never came back: continue on a new canvas with the Canvas2D backend. */
  #fallBack(): void {
    if (this.#destroyed || this.#backend === null || !this.#backend.contextLost) return;
    const old = this.#canvas;
    const parent = old.parentElement;
    if (parent === null) {
      this.#hostDiagnostics.push(fail("runtime/context-lost", "the WebGL2 context was lost and did not come back, and the canvas is not in the page, so it cannot be replaced"));
      return;
    }
    const next = this.#host.createCanvas(parent);
    next.className = old.className;
    next.style.cssText = old.style.cssText;
    old.replaceWith(next);
    this.#detachOutput();
    if (this.#owned) old.remove();
    this.#canvas = next;
    this.#owned = true;
    this.#hostDiagnostics.push(warn("runtime/context-lost", "the WebGL2 context was lost and did not come back, so the player switched to Canvas2D on a new canvas", "read `player.canvas`; the old canvas element is no longer in use"));
    try {
      this.#attachOutput("canvas2d");
    } catch (e) {
      this.#hostDiagnostics.push(fail("runtime/backend-unavailable", `Canvas2D could not be started: ${reason(e)}`));
      return;
    }
    if (this.#a11y !== null) this.#a11y.update();
    this.#draw();
  }
}

/** The a11y package takes the canvas as its own small interface; a real canvas element has everything it uses. */
function browserCanvasOf(canvas: HTMLCanvasElement): A11yOptions["canvas"] {
  return canvas as unknown as A11yOptions["canvas"];
}

/** True when `getContext("webgl2")` hands back a context that is already lost (a previous backend gave it back). */
function isReleasedContext(canvas: HTMLCanvasElement): boolean {
  const gl = canvas.getContext("webgl2") as { isContextLost?: () => boolean } | null;
  return gl !== null && typeof gl.isContextLost === "function" && gl.isContextLost();
}

function scriptSpecifier(schema: ComponentSchema): string | null {
  return typeof schema.source === "object" ? schema.source.script : null;
}

/**
 * Builds the registry: every component the bundle's schemas name, from the chunk or script module that has its class.
 * Failures are diagnostics and leave that component unregistered, so the engine reports it as unknown instead of the mount dying.
 */
async function buildRegistry(bundle: GriddleBundle, o: MountOptions, diagnostics: Diagnostic[]): Promise<RuntimeRegistry> {
  const registry = new RuntimeRegistry();
  const given: Record<string, Module | undefined> = {};
  for (const [k, m] of Object.entries(o.scripts ?? {})) given[normalizeScriptPath(k)] = m;

  await Promise.all(
    bundle.schemas.map(async (schema) => {
      const spec = scriptSpecifier(schema);
      try {
        let mod: Module | undefined;
        if (spec === null) {
          const found = builtinLoader(schema.type);
          if (found === null) return;
          mod = await chunk(found.key, found.load);
        } else {
          mod = given[normalizeScriptPath(spec)];
          if (mod === undefined && o.importScript !== undefined) mod = await o.importScript(spec);
          if (mod === undefined) {
            diagnostics.push(warn("runtime/script-missing", `component \`${schema.type}\` comes from script "${spec}", which was not provided`, "pass it in `scripts`, or give `importScript`"));
            return;
          }
        }
        const ctor = mod[schema.type];
        if (typeof ctor !== "function") {
          diagnostics.push(warn(spec === null ? "runtime/chunk-failed" : "runtime/script-missing", `${spec === null ? "the module" : `script "${spec}"`} does not export \`${schema.type}\``));
          return;
        }
        registry.register(schema.type, ctor as never, schema);
      } catch (e) {
        diagnostics.push(fail(spec === null ? "runtime/chunk-failed" : "runtime/script-failed", `component \`${schema.type}\` could not be loaded: ${reason(e)}`));
      }
    }),
  );
  return registry;
}

/** Builds one artboard's scene (with physics when it uses it), its renderer and its effects, over shared assets. */
async function buildArtboard(
  bundle: GriddleBundle,
  info: ArtboardInfo,
  options: MountOptions,
  registry: RuntimeRegistry,
  diagnostics: Diagnostic[],
  assets: RenderAssets,
): Promise<{ scene: Scene; physics: { dispose(): void } | null; renderer: SceneRenderer; fx: { passes(): readonly PostPass[] } | null }> {
  const loadOptions = { registry, artboard: info.name, dev: options.dev ?? false };
  let scene: Scene;
  let physics: { dispose(): void } | null = null;
  if (info.uses.physics) {
    const mod = (await loadPhysics()) as typeof import("@griddle/physics/load");
    const r = await mod.loadSceneWithPhysics(bundle.file, { ...loadOptions, force: true, ...(options.physics?.loader === undefined ? {} : { loader: options.physics.loader }) });
    scene = r.scene;
    physics = r.physics;
  } else {
    scene = loadScene(bundle.file, loadOptions).scene;
  }
  const renderer = new SceneRenderer(assets);
  renderer.background = assets.backgroundOf(info.name);
  let fx: { passes(): readonly PostPass[] } | null = null;
  if (info.uses.fx.length > 0) {
    const mod = (await loadFxState()) as typeof import("@griddle/fx/state");
    fx = mod.fxOf(scene).bind(renderer);
  }
  void diagnostics;
  return { scene, physics, renderer, fx };
}

/**
 * Mounts a project on a container (a canvas is made inside it) or on a canvas you made. Resolves with the player, or with
 * `{ ok: false, diagnostics }`; it never rejects. Use {@link mount} when you would rather catch an exception.
 *
 * @example
 * const r = await tryMount(el, "./hud.grdb");
 * if (!r.ok) console.error(r.diagnostics.map((d) => d.message));
 */
export async function tryMount<VM extends ViewModelTypes = ViewModelTypes>(target: HTMLElement, input: LoadInput, options: MountOptions = {}): Promise<MountResult<VM>> {
  const built: { stop(): void }[] = [];
  const abort = (): MountResult<VM> => ({ ok: false, diagnostics: [fail("runtime/aborted", "the mount was cancelled before the player was ready")] });
  try {
    const host: PlayerHost = { ...browserHost(), ...options.host };
    const loaded = await load(input, options);
    if (!loaded.ok) return loaded;
    if (options.signal?.aborted) return abort();
    const { bundle } = loaded;
    const diagnostics: Diagnostic[] = [...loaded.diagnostics];

    const info = options.artboard === undefined ? bundle.artboards[0] : bundle.artboards.find((a) => a.name === options.artboard);
    if (info === undefined) {
      const names = bundle.artboards.map((a) => a.name).join(", ");
      return { ok: false, diagnostics: [...diagnostics, fail("runtime/unknown-artboard", `the project has no artboard called \`${options.artboard}\``, `artboards: ${names}`)] };
    }

    const registry = await buildRegistry(bundle, options, diagnostics);
    if (options.signal?.aborted) return abort();

    const assets = new RenderAssets(bundle.assets);
    const art = await buildArtboard(bundle, info, { ...options, dev: options.dev ?? loaded.fromSource }, registry, diagnostics, assets);
    const { scene, physics, renderer, fx } = art;
    built.push({ stop: () => (physics?.dispose(), scene.dispose()) });
    if (options.signal?.aborted) {
      built.pop()?.stop();
      return abort();
    }

    const a11yOn = options.a11y !== false;
    let a11yModule: typeof import("@griddle/a11y/attach") | null = null;
    if (a11yOn) {
      try {
        a11yModule = (await loadA11y()) as typeof import("@griddle/a11y/attach");
      } catch (e) {
        diagnostics.push(fail("runtime/chunk-failed", `the accessibility layer could not be loaded: ${reason(e)}`, "the player runs without it; check that the chunk is served"));
      }
    }
    if (options.signal?.aborted) {
      built.pop()?.stop();
      return abort();
    }

    if (options.data !== undefined) {
      applyData(scene, options.data, diagnostics);
      // Bindings and machines read the new values now, so the first frame already shows them (the loop would take a frame).
      scene.settle();
    }

    const owned = !isCanvas(target);
    let canvas: HTMLCanvasElement;
    if (owned) {
      canvas = host.createCanvas(target);
      canvas.style.display = "block";
      canvas.style.margin = "0 auto";
      positionContainer(target);
      target.append(canvas);
    } else {
      canvas = target as HTMLCanvasElement;
    }

    const player = new Player<VM>({ target, bundle, registry, info, scene, assets, renderer, fx, a11yModule, physics, options: { ...options, dev: options.dev ?? loaded.fromSource }, host, diagnostics }, canvas, owned);
    built.length = 0;
    try {
      player._start();
    } catch (e) {
      player.destroy();
      if (e instanceof MountError) return { ok: false, diagnostics: [...diagnostics, ...e.diagnostics] };
      throw e;
    }
    return { ok: true, player, diagnostics };
  } catch (e) {
    for (const b of built) {
      try {
        b.stop();
      } catch {
        // already failing; the first error is the one worth reporting
      }
    }
    if (e instanceof MountError) return { ok: false, diagnostics: [...e.diagnostics] };
    return { ok: false, diagnostics: [fail("runtime/mount-failed", `mounting failed: ${reason(e)}`)] };
  }
}

/**
 * Mounts a project and returns the player. Throws a {@link MountError} (with `diagnostics`) when it cannot.
 *
 * @example
 * const player = await mount(document.getElementById("hud")!, "./hud.grdb", { artboard: "Hud", fit: "integer" });
 * player.data("Player").hp = 50;
 */
export async function mount<VM extends ViewModelTypes = ViewModelTypes>(target: HTMLElement, input: LoadInput, options: MountOptions = {}): Promise<Player<VM>> {
  const r = await tryMount<VM>(target, input, options);
  if (!r.ok) throw new MountError(r.diagnostics);
  return r.player;
}

/** The accessibility mirror and the canvas are positioned against the container, so a static one becomes the reference. */
function positionContainer(container: HTMLElement): void {
  const g = globalThis as { getComputedStyle?: (el: Element) => { position: string } };
  if (typeof g.getComputedStyle === "function" && g.getComputedStyle(container).position === "static") container.style.position = "relative";
}

/** Lower case without `-` and `_`: `is-hurt`, `isHurt` and `IS_HURT` are the same name. */
const plain = (s: string): string => s.toLowerCase().replace(/[-_]/g, "");

/** The entry of `names` that equals `wanted`, or the only one that equals it ignoring case, `-` and `_` (HTML attributes are lower case). */
function matchName(names: Iterable<string>, wanted: string): string | undefined {
  let loose: string | undefined;
  let looseCount = 0;
  for (const n of names) {
    if (n === wanted) return n;
    if (plain(n) === plain(wanted)) {
      loose = n;
      looseCount++;
    }
  }
  return looseCount === 1 ? loose : undefined;
}

/**
 * Writes view model values. Names match exactly, or ignoring case, `-` and `_` (so `data-player-is-hurt` finds `Player.isHurt`).
 * A string value is read by the property's type: `"50"` is a number for a `number`, `"false"` is false for a `bool`, and any
 * other value but `"0"`, `"false"` and `"off"` fires a `trigger`. Unknown names become `runtime/unknown-data` warnings.
 *
 * @example
 * applyData(scene, { Player: { hp: 50 } }, diagnostics);
 */
export function applyData(scene: Scene, data: NonNullable<MountOptions["data"]>, diagnostics: Diagnostic[]): void {
  for (const [name, props] of Object.entries(data)) {
    const vmName = matchName(scene.viewModels.keys(), name);
    const vm = vmName === undefined ? undefined : scene.viewModels.get(vmName);
    if (vm === undefined) {
      diagnostics.push(warn("runtime/unknown-data", `no view model called \`${name}\`, so its values were ignored`));
      continue;
    }
    for (const [prop, value] of Object.entries(props)) {
      const propName = matchName(vm.props.map((p) => p.name), prop);
      const index = propName === undefined ? -1 : vm.indexOf(propName);
      if (index < 0) {
        diagnostics.push(warn("runtime/unknown-data", `view model \`${vm.name}\` has no property \`${prop}\`, so \`${String(value)}\` was ignored`));
        continue;
      }
      const type = vm.props[index]!.type;
      if (typeof value === "string" && type !== "text") {
        const off = value === "0" || value === "false" || value === "off";
        if (type === "bool") vm.setAt(index, !off);
        else if (type === "trigger") {
          if (!off) vm.fire(index);
        } else vm.setAt(index, Number(value));
      } else if (type === "trigger") {
        if (value) vm.fire(index);
      } else vm.setAt(index, value);
    }
  }
}
