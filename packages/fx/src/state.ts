/**
 * `FxState`: everything the fx components of one scene share.
 *
 * It holds the per-node effect arrays the renderer reads (flash tints, damage trails), the particle pool,
 * the camera shake offset, the flash guard and the reduced-motion watcher, and it implements `RenderFx`, the
 * interface `@griddle/render`'s `SceneRenderer` draws with. Components reach it through {@link fxOf}; a host
 * binds it to its renderer with {@link FxState.bind} and hands {@link FxState.passes} to the backend each frame.
 *
 * Nothing here allocates per frame once the arrays have grown: node data lives in typed arrays indexed by
 * the node's slot, particles in the pool, and passes in a reused array.
 */
import type { Component, Scene, SceneNode } from "@griddle/core";
import type { DrawList, PostPass, RenderAssets, RenderFx, SceneRenderer } from "@griddle/render";
import { ZERO_SPAN } from "@griddle/lang";
import type { Camera } from "./camera";
import { FlashGuard } from "./flash-guard";
import { ParticlePool } from "./particles";
import { PostEffect } from "./post-effect";
import { ReducedMotion, sharedReducedMotion } from "./reduced-motion";
import { Rng } from "./rng";

/** Fixed step of the particle simulation, in seconds. */
export const PARTICLE_STEP = 1 / 60;
/** Most steps one `tick` runs: 10 s of catching up, for frames that were not rendered. Longer gaps drop the rest. */
const MAX_STEPS = 600;

/** What a post effect may read when it fills in its pass. */
export interface PassContext {
  /** The assets the frame is drawn with. */
  readonly assets: RenderAssets;
  /**
   * Packed RGBA the frame is cleared to, in `bg[0]`. A typed array, because a color above 2^31 passed or returned
   * through a call that is not inlined would be boxed on the heap every frame.
   */
  readonly bg: Float64Array;
  /** Resolves a palette char code to `slot << 8 | index`, or -1. */
  color(code: number): number;
  /** Reports a problem once. */
  warnOnce(key: string, code: string, message: string, node: SceneNode, component: string, hint: string): void;
}

/** What the state needs to know of the scene camera's `Camera` component. */
export interface CameraLike {
  /** Palette char of the clear color. */
  readonly background: string;
}

const states = new WeakMap<Scene, FxState>();

/**
 * The fx state of a scene, made on first use.
 *
 * @example
 * const fx = fxOf(scene);
 * renderer.fx = fx;
 */
export function fxOf(scene: Scene): FxState {
  let s = states.get(scene);
  if (s === undefined) {
    s = new FxState(scene);
    states.set(scene, s);
  }
  return s;
}

/**
 * Shared state of the fx components of one scene.
 *
 * @example
 * const fx = fxOf(scene).bind(renderer);
 * scene.advance(1 / 60);
 * renderer.render(backend, scene, fx.passes(), scale);
 */
export class FxState implements RenderFx {
  /** Flashes: at most three starts a second per node (and per screen). Replace it to share one guard across scenes. */
  guard = new FlashGuard(3, 1000, 334);
  /** Whether the player wants reduced motion. */
  motion: ReducedMotion = sharedReducedMotion();
  readonly rng = new Rng();
  readonly pool = new ParticlePool();
  /** The renderer this is bound to, or `null`. */
  renderer: SceneRenderer | null = null;
  /** Whole-pixel shake of the scene camera this frame. */
  shakeX = 0;
  shakeY = 0;
  /** The `Camera` component of the scene camera, while it is enabled. */
  camera: CameraLike | null = null;
  /** Every enabled `Camera` component, the scene camera's included, in the order they were enabled. */
  readonly cameras: Camera[] = [];

  /** Palette char code of each node's flash tint (0 = none), by slot. */
  tint = new Uint8Array(0);
  /** Lost part of each progress node's bar, 0..1 of its width (negative = no trail), by slot. */
  trailFrac = new Float32Array(0);
  /** Palette char code of each node's trail color, by slot. */
  trailChar = new Uint8Array(0);

  readonly #scene: Scene;
  #assets: RenderAssets | null = null;
  /** `slot << 8 | index` + 2 per char code; 0 = not looked up yet. */
  readonly #colors = new Int32Array(256);
  /** `[scene time of the last tick in ms, seconds of simulation not stepped yet, the clear color last given to the renderer]`. A typed array: doubles in object fields can be boxed. */
  readonly #clock = Float64Array.of(-1, 0, -1);
  readonly #mainPasses: PostPass[] = [];
  readonly #warned = new Set<string>();
  readonly #ctx: PassContext;
  /** `resolve` as a stored function: passing a method would make a closure per frame. */
  readonly #resolve = (code: number): number => this.color(code);

  constructor(scene: Scene) {
    this.#scene = scene;
    const self = this;
    this.#ctx = {
      get assets(): RenderAssets {
        return self.#assets!;
      },
      bg: new Float64Array(1),
      color: self.#resolve,
      warnOnce: (key, code, message, node, component, hint) => self.warnOnce(key, code, message, node, component, hint),
    };
  }

  /** The scene. */
  get scene(): Scene {
    return this.#scene;
  }

  /** The assets effects resolve colors and sprite sizes with. `null` until {@link bind} or {@link useAssets}. */
  get assets(): RenderAssets | null {
    return this.#assets;
  }

  /**
   * Sets the assets (without a renderer: headless tests, or tools that only need `passes`).
   *
   * @example
   * fxOf(scene).useAssets(assets);
   */
  useAssets(assets: RenderAssets | null): this {
    this.#assets = assets;
    this.#colors.fill(0);
    return this;
  }

  /**
   * Binds the state to the renderer that draws the scene: the renderer draws tints, trails, particles and shake
   * from here, and the frame's clear color follows the scene camera's `Camera.background`.
   *
   * @example
   * fxOf(scene).bind(renderer);
   */
  bind(renderer: SceneRenderer): this {
    this.renderer = renderer;
    renderer.fx = this;
    return this.useAssets(renderer.assets);
  }

  // ---------------------------------------------------------------- colors

  /** Packed `slot << 8 | index` of the palette char `code`, or -1 (looked up once per char). */
  color(code: number): number {
    const assets = this.#assets;
    if (assets === null) return -1;
    let c = this.#colors[code & 255]!;
    if (c === 0) {
      c = assets.colorOf(code) + 2;
      this.#colors[code & 255] = c;
    }
    return c - 2;
  }

  /** Reports a warning once per `key`. */
  warnOnce(key: string, code: string, message: string, node: SceneNode, component: string, hint: string): void {
    if (this.#warned.has(key)) return;
    this.#warned.add(key);
    this.#scene.report({ severity: "warning", code, message, span: ZERO_SPAN, component, nodeId: node.id, hint });
  }

  // ---------------------------------------------------------------- per-node effects

  #ensure(slot: number): void {
    if (slot < this.tint.length) return;
    let n = Math.max(64, this.tint.length);
    while (n <= slot) n *= 2;
    const tint = new Uint8Array(n);
    tint.set(this.tint);
    const frac = new Float32Array(n).fill(-1);
    frac.set(this.trailFrac);
    const chars = new Uint8Array(n);
    chars.set(this.trailChar);
    this.tint = tint;
    this.trailFrac = frac;
    this.trailChar = chars;
  }

  /** Tints a node's sprite in the palette char `code` (0 removes the tint). */
  setTint(slot: number, code: number): void {
    if (slot >= this.tint.length) {
      if (code === 0) return;
      this.#ensure(slot);
    }
    this.tint[slot] = code;
  }

  /** Shows a damage trail on a progress node: the bar was `frac` (0..1) full, drawn in the palette char `code`. */
  setTrail(slot: number, frac: number, code: number): void {
    if (slot >= this.tint.length) this.#ensure(slot);
    this.trailFrac[slot] = frac;
    this.trailChar[slot] = code;
  }

  /** Removes a node's trail. */
  clearTrail(slot: number): void {
    if (slot < this.trailFrac.length) this.trailFrac[slot] = -1;
  }

  // ---------------------------------------------------------------- RenderFx

  tintColor(slot: number): number {
    if (slot >= this.tint.length) return -1;
    const t = this.tint[slot]!;
    return t === 0 ? -1 : this.color(t);
  }

  trail(list: DrawList, slot: number, x: number, y: number, w: number, maxW: number, h: number): void {
    if (slot >= this.trailFrac.length) return;
    const f = this.trailFrac[slot]!;
    if (!(f >= 0)) return;
    const to = Math.round(maxW * f) | 0;
    if (to <= w || h <= 0) return;
    const c = this.color(this.trailChar[slot]!);
    if (c < 0) return;
    list.solid((x + w) | 0, y, (to - w) | 0, h, c >> 8, c & 255);
  }

  overlay(list: DrawList, ox: number, oy: number): void {
    this.tick();
    const r = this.renderer;
    if (r !== null && list === r.list) this.#followCamera(r);
    if (this.pool.count > 0) this.pool.draw(list, ox, oy, this.#resolve);
  }

  /**
   * Advances the particle pool to the scene's time, once however many places ask (the renderer, a burst, a test). The pool
   * steps at a fixed 60 Hz; the time it has not used yet carries over. It follows `time.now`, so frames that were not rendered
   * (a headless run, a throttled tab) still age the particles, up to 10 s at once.
   */
  tick(): void {
    const clock = this.#clock;
    const now = this.#scene.time.now;
    if (now === clock[0]) return;
    // The first tick has nothing to catch up on.
    if (clock[0]! >= 0) clock[1] = clock[1]! + (now - clock[0]!) / 1000;
    clock[0] = now;
    let steps = 0;
    while (clock[1]! + 1e-9 >= PARTICLE_STEP && steps < MAX_STEPS) {
      this.pool.step(PARTICLE_STEP);
      clock[1] = clock[1]! - PARTICLE_STEP;
      steps++;
    }
    if (steps === MAX_STEPS) clock[1] = 0;
  }
  /** Clear color of the frame follows the scene camera's `Camera.background`. */
  #followCamera(r: SceneRenderer): void {
    const cam = this.camera;
    if (cam === null || this.#assets === null) return;
    const c = this.color(cam.background.charCodeAt(0));
    if (c < 0) return;
    // Only when it changed: a color above 2^31 stored in an object field is boxed on the heap, which is garbage every frame.
    const v = this.#assets.lutRow(c >> 8)[c & 255]!;
    if (v !== this.#clock[2]) {
      this.#clock[2] = v;
      r.background = v;
    }
  }

  // ---------------------------------------------------------------- post passes

  /**
   * The enabled post effects of the scene camera, in component order, ready for `backend.post`. The
   * returned array is reused; its passes are filled in from the components' current field values.
   *
   * @example
   * renderer.render(backend, scene, fx.passes(), scale);
   */
  passes(): readonly PostPass[] {
    const r = this.renderer;
    this.#ctx.bg[0] = r === null ? 0 : r.background;
    return this.collectPasses(this.#scene.camera, this.#mainPasses);
  }

  /**
   * Collects the enabled post effects of one camera node into `out` (reused; the result is `out`). The color that camera
   * clears to must be in `ctx.bg[0]` (see {@link FxState.setBackground}).
   */
  collectPasses(node: SceneNode, out: PostPass[]): readonly PostPass[] {
    let n = 0;
    if (this.#assets !== null) {
      const ctx = this.#ctx;
      const comps = node.components;
      for (let i = 0; i < comps.length; i++) {
        const c: Component = comps[i]!;
        if (!(c instanceof PostEffect) || !c.__live) continue;
        c.sync(ctx);
        out[n++] = c.pass;
      }
    }
    while (out.length > n) out.pop();
    return out;
  }

  /** Sets the clear color extra cameras' passes see (`Outline` needs it). */
  setBackground(packed: number): void {
    this.#ctx.bg[0] = packed;
  }

  /** Forgets every effect (the scene restarts). */
  reset(): void {
    this.tint.fill(0);
    this.trailFrac.fill(-1);
    this.pool.clear();
    this.guard.clear();
    this.shakeX = 0;
    this.shakeY = 0;
    this.#clock[0] = -1;
    this.#clock[1] = 0;
    this.#clock[2] = -1;
  }
}
