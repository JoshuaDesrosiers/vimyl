/**
 * `attachA11y`: everything of this package wired to one scene, one canvas and one backend.
 *
 * The player (`@griddle/runtime`) calls it once after it made the backend and loaded the scene, then each frame:
 *
 * ```
 * scene.advance(dt);
 * a11y.update();                              // flash guard, DOM mirror, live regions
 * renderer.render(a11y.backend, scene, fx.passes(), scale);   // the backend draws the focus ring
 * ```
 *
 * and `a11y.setLayout(layout, dpr)` whenever the canvas is resized. `a11y.settings` is `player.settings`.
 */
import type { Scene, SceneNode } from "@griddle/core";
import { fxOf, FlashGuard, type ReducedMotion } from "@griddle/fx";
import type { Backend, Layout, RenderAssets, SceneRenderer } from "@griddle/render";
import type { Accessible } from "./accessible";
import { BlinkGuard } from "./blink-guard";
import { CanvasSemantics, hasInput } from "./canvas";
import { browserDocument, browserPage, type CanvasLike, type DocumentLike, type ElementLike, type PageLike } from "./dom";
import { FocusRing, FocusRingBackend } from "./focus-ring";
import { holdToToggleTarget, type ToggleTarget } from "./hold-toggle";
import { highContrastPreset } from "./high-contrast";
import type { Politeness } from "./live-regions";
import { Mirror, type MirrorSink } from "./mirror";
import { NodeInputs } from "./node-inputs";
import { PauseOnBlur, type PauseHost } from "./pause";
import { A11ySettings, type SettingKey, type StorageLike } from "./settings";
import type { EventTargetLike } from "@griddle/core";

/** Options of {@link attachA11y}. */
export interface A11yOptions {
  scene: Scene;
  assets: RenderAssets;
  /** The backend that draws the scene. Palette swaps (high contrast) are uploaded to it. */
  backend: Backend;
  /** The output canvas. The mirror becomes a sibling of it. */
  canvas: CanvasLike;
  /** Names the settings in storage: `griddle:<gameId>:settings`. */
  gameId: string;
  /** The renderer, so the focus ring follows camera shake. */
  renderer?: SceneRenderer;
  /** The artboard's `label` (see `artboardLabel`). Default: "Interactive graphic". */
  label?: string | null;
  /** Controls help, exposed to the canvas with `aria-describedby`. */
  helpText?: string;
  /** Force `application` (true) or `img` (false) for the canvas. Default: `application` when the scene has anything to operate. */
  interactive?: boolean;
  /** Settings to use (to share between players), or the options of new ones. */
  settings?: A11ySettings;
  storage?: StorageLike | null;
  /** The player's loop, for pause on blur. Without it nothing is paused. */
  pause?: PauseHost;
  /** Where the mirror goes. Default: the canvas's parent. */
  parent?: ElementLike;
  /** Defaults to the real `document`. */
  document?: DocumentLike | null;
  /** `window` and `document` as event targets, for pause on blur. Defaults to the real page. */
  page?: PageLike | null;
  /** One guard for several players. */
  guard?: FlashGuard;
}

/** What the player can listen to. */
export interface A11yEvents {
  /** A button or checkbox was operated. */
  activate: (node: SceneNode, component: Accessible) => void;
  /** A slider was nudged by -1 or +1. */
  adjust: (node: SceneNode, component: Accessible, direction: -1 | 1) => void;
}

/**
 * The accessibility runtime of one player.
 *
 * @example
 * const a11y = attachA11y({ scene, assets, backend, canvas, gameId: "ghost-hud", label: "Ghost HUD" });
 * a11y.on("activate", (node) => console.log(node.id));
 */
export class A11y {
  readonly settings: A11ySettings;
  /** The reduced-motion watcher (`settings.motion`), shared with `@griddle/fx`. */
  readonly motion: ReducedMotion;
  /** The flash guard shared with `@griddle/fx`: `HitFlash`, `Lifetime` and your own full-screen effects ask it. */
  readonly guard: FlashGuard;
  readonly blink: BlinkGuard;
  readonly inputs = new NodeInputs();
  readonly mirror: Mirror;
  readonly ring: FocusRing;
  /** Use this backend for rendering: it draws the focus ring after the post passes. */
  readonly backend: FocusRingBackend;
  readonly semantics: CanvasSemantics;

  readonly #o: A11yOptions;
  readonly #listeners: { [K in keyof A11yEvents]: A11yEvents[K][] } = { activate: [], adjust: [] };
  readonly #stops: (() => void)[] = [];
  readonly #toggles: ToggleTarget[] = [];
  #snapshot: Uint32Array | null = null;
  #pause: PauseOnBlur | null = null;

  constructor(options: A11yOptions) {
    this.#o = options;
    const { scene, assets, canvas } = options;
    const doc = options.document === undefined ? browserDocument() : options.document;
    const parent = options.parent ?? canvas.parentElement;
    if (doc === null || parent === null) throw new TypeError("attachA11y needs a document and a canvas that is in the page");

    this.settings = options.settings ?? new A11ySettings({ gameId: options.gameId, ...(options.storage === undefined ? {} : { storage: options.storage }) });
    this.motion = this.settings.motion;
    this.guard = options.guard ?? new FlashGuard(3, 1000, 334);
    const fx = fxOf(scene);
    fx.motion = this.motion;
    fx.guard = this.guard;
    this.blink = new BlinkGuard(scene, new FlashGuard(3, 1000), new FlashGuard(1, 1000), this.motion);

    const sink: MirrorSink = {
      activate: (node, c) => {
        for (const fn of [...this.#listeners.activate]) fn(node, c);
      },
      adjust: (node, c, d) => {
        for (const fn of [...this.#listeners.adjust]) fn(node, c, d);
      },
    };
    this.mirror = new Mirror({ scene, assets, doc, parent, inputs: this.inputs, sink });
    const renderer = options.renderer;
    this.ring = new FocusRing({
      scene,
      assets,
      rects: this.mirror.rects,
      inputs: this.inputs,
      shake: renderer === undefined ? null : { get shakeX() { return renderer.fx.shakeX; }, get shakeY() { return renderer.fx.shakeY; } },
    });
    this.backend = new FocusRingBackend(options.backend, this.ring);
    this.semantics = new CanvasSemantics(canvas, doc, this.mirror.container);
    this.mirror.onRebuild = () => this.refresh();
    this.refresh();

    // Settings drive the scene.
    scene.time.scale = this.settings.gameSpeed;
    this.settings.applyTo(scene.input);
    if (this.settings.highContrast) this.#setHighContrast(true);
    this.#stops.push(this.settings.subscribe((key) => this.#onSetting(key)));

    const page = options.page === undefined ? browserPage() : options.page;
    if (options.pause !== undefined && page !== null) {
      this.#pause = new PauseOnBlur(page, this.settings, options.pause, (text) => this.announce(text));
    }
  }

  /**
   * One frame of accessibility work. Call it after `scene.advance` and before drawing: it keeps blinking nodes inside the
   * flash rule, brings the DOM mirror up to date and writes queued announcements.
   *
   * @example
   * scene.advance(dt);
   * a11y.update();
   */
  update(): void {
    this.blink.update();
    this.mirror.update();
  }

  /**
   * Tells the mirror how the artboard sits in the canvas. Call after every resize, with the layout the player computed.
   *
   * @example
   * a11y.setLayout(computeLayout(w, h, devicePixelRatio, 96, 64), devicePixelRatio);
   */
  setLayout(layout: Layout, dpr: number): void {
    const c = this.#o.canvas;
    this.mirror.setView({ scale: layout.scale, dpr, offsetX: layout.offsetX, offsetY: layout.offsetY, left: c.offsetLeft, top: c.offsetTop, cssW: layout.styleW, cssH: layout.styleH });
  }

  /** Re-reads what the canvas is: its role depends on what the scene has. Called when the mirrored nodes change. */
  refresh(): void {
    const o = this.#o;
    this.semantics.apply({
      label: o.label ?? "Interactive graphic",
      interactive: o.interactive ?? hasInput(o.scene),
      helpText: o.helpText ?? "",
    });
  }

  /**
   * Reads a message out in a live region.
   *
   * @example
   * a11y.announce("Game over", "assertive");
   */
  announce(text: string, politeness: Politeness = "polite"): void {
    this.mirror.live.announce(text, politeness);
  }

  /** Moves keyboard focus to a mirrored node. Returns false when the node has no element. */
  focus(node: SceneNode): boolean {
    const el = this.mirror.elementOf(node);
    if (el === null || el.hidden) return false;
    el.focus({ preventScroll: true });
    return true;
  }

  /**
   * Listens to what people do with the controls. Returns the function that stops listening.
   *
   * @example
   * const stop = a11y.on("activate", (node) => scene.viewModels.get("Menu")!.fire(0));
   */
  on<K extends keyof A11yEvents>(type: K, fn: A11yEvents[K]): () => void {
    const list = this.#listeners[type] as A11yEvents[K][];
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  /**
   * An event target for `scene.input.attach(...)` that applies hold-to-toggle.
   *
   * @example
   * const detach = scene.input.attach(a11y.inputTarget(window));
   */
  inputTarget(target: EventTargetLike): EventTargetLike {
    const t = holdToToggleTarget(target, this.settings);
    this.#toggles.push(t);
    return t;
  }

  /** Removes the mirror and every listener. The settings stay saved. */
  dispose(): void {
    for (const stop of this.#stops) stop();
    this.#stops.length = 0;
    for (const t of this.#toggles) t.dispose();
    this.#toggles.length = 0;
    this.#pause?.dispose();
    this.#pause = null;
    this.mirror.dispose();
    this.semantics.dispose();
  }

  #onSetting(key: SettingKey): void {
    const o = this.#o;
    switch (key) {
      case "gameSpeed":
        o.scene.time.scale = this.settings.gameSpeed;
        break;
      case "highContrast":
        this.#setHighContrast(this.settings.highContrast);
        this.announce(this.settings.highContrast ? "High contrast on" : "High contrast off");
        break;
      case "actions":
      case "axes":
        this.settings.applyTo(o.scene.input);
        break;
      default:
        break;
    }
  }

  /** Swaps the palettes for the generated high-contrast ones, or back to what they were. One LUT row upload each. */
  #setHighContrast(on: boolean): void {
    const { assets, backend } = this.#o;
    if (on) {
      if (this.#snapshot === null) this.#snapshot = assets.lut.slice();
      assets.applyPreset(backend, highContrastPreset(assets));
    } else if (this.#snapshot !== null) {
      assets.lut.set(this.#snapshot);
      for (let s = 0; s < assets.slotCount; s++) backend.setPalette(s, assets.lutRow(s));
      this.#snapshot = null;
    }
    this.ring.invalidate();
  }
}

/**
 * Attaches accessibility to a scene: the DOM mirror, focus ring, flash and motion guards, settings, canvas semantics and
 * pause on blur.
 *
 * @example
 * const a11y = attachA11y({ scene, assets, backend, canvas, gameId: "ghost-hud", label: "Ghost HUD" });
 */
export function attachA11y(options: A11yOptions): A11y {
  return new A11y(options);
}
