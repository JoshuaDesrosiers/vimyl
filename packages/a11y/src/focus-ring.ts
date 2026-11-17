/**
 * The focus ring.
 *
 * The focused node gets a 2 px ring in a palette color, drawn by the renderer after post-processing so scanlines and
 * dithering never eat it. `FocusRingBackend` wraps a backend: it forwards everything, and in `present` (after the post
 * passes, before the upscale) it submits the ring as four solid quads in one extra draw. That is why it works with
 * either backend and needs nothing from `SceneRenderer`: `renderer.render(ringBackend, ...)`.
 *
 * The color is the palette entry with the best worst-case contrast against the pixels the ring touches: the 1 px border
 * inside the node's rectangle and the 1 px line just outside the ring. Reading those pixels back costs a `readPixels` on
 * WebGL2, so the color is chosen again only when focus moves, when the palette or picture behind may have changed (at most
 * every 500 ms, which also keeps the ring from flickering faster than the flash rule allows), or on `invalidate()`.
 * Every other frame is four rectangles in a reused draw list.
 */
import { NF, type Scene } from "@griddle/core";
import { DrawList, alpha, type Backend, type FrameTarget, type IndexAtlas, type PostPass, type RenderAssets } from "@griddle/render";
import type { Diagnostic } from "@griddle/lang";
import { contrastRatio } from "./contrast";
import type { NodeInputs } from "./node-inputs";
import type { NodeRects } from "./rect";

/** Ring thickness in artboard pixels. */
export const RING_WIDTH = 2;
/** The ring color is chosen again at most this often while focus stays put, in milliseconds. */
export const RING_RECHECK_MS = 500;

const SHOWN = NF.visible | NF.activeInHierarchy;
const MAX_NEIGHBORS = 64;

/**
 * Decides where the ring goes and what color it has, and fills a draw list with it.
 *
 * @example
 * const ring = new FocusRing({ scene, assets, rects, inputs });
 * if (ring.prepare(96, 64, (out) => backend.readNative(out))) backend.submit(ring.list);
 */
export class FocusRing {
  /** The four bars, rebuilt by every {@link prepare}. */
  readonly list: DrawList = new DrawList(8);
  /** The rectangle the ring surrounds, as of the last `prepare`: x, y, w, h. */
  readonly rect = new Int32Array(4);
  /** Number of times the color was picked (each one is a pixel readback). */
  picks = 0;

  readonly #scene: Scene;
  readonly #assets: RenderAssets;
  readonly #rects: NodeRects;
  readonly #inputs: NodeInputs;
  readonly #shake: { readonly shakeX: number; readonly shakeY: number } | null;
  /** `[slot << 8 | index of the ring color, slot the color was picked for]`. */
  readonly #pick = Int32Array.of(-1, -1);
  readonly #at = Float64Array.of(-1e9);
  #pixels = new Uint32Array(0);
  readonly #neighbors = new Uint32Array(MAX_NEIGHBORS);
  /** Distinct opaque colors of the first palette row, while a color is being chosen. */
  readonly #cand = new Uint32Array(256);
  /** `[worst contrast of the candidate, best worst contrast so far]`: doubles live in a typed array so they are never boxed. */
  readonly #score = new Float64Array(2);
  #count = 0;

  constructor(options: {
    scene: Scene;
    assets: RenderAssets;
    rects: NodeRects;
    inputs: NodeInputs;
    /** The renderer's `fx` (camera shake moves the picture, so the ring follows it). */
    shake?: { readonly shakeX: number; readonly shakeY: number } | null;
  }) {
    this.#scene = options.scene;
    this.#assets = options.assets;
    this.#rects = options.rects;
    this.#inputs = options.inputs;
    this.#shake = options.shake ?? null;
  }

  /** The packed `slot << 8 | index` color of the ring right now, or -1. */
  get color(): number {
    return this.#pick[0]!;
  }

  /** Makes the next {@link prepare} choose the color again (a palette preset or the high-contrast switch changed the colors). */
  invalidate(): void {
    this.#at[0] = -1e9;
  }

  /**
   * Builds the ring for a `w` x `h` frame. `read` copies the frame's final pixels into the array it is given
   * (`backend.readNative`); it is called only when the color has to be chosen. Returns true when there is a ring to draw
   * (something is focused with the focus ring visible, and its rectangle is on the frame).
   *
   * @example
   * const drawn = ring.prepare(96, 64, (out) => backend.readNative(out));
   */
  prepare(w: number, h: number, read: (out: Uint32Array) => void): boolean {
    this.list.clear();
    const inputs = this.#inputs;
    const slot = inputs.focusSlot;
    if (slot < 0 || !inputs.focusVisible) return false;
    const scene = this.#scene;
    const node = scene.nodes[slot];
    if (node === null || node === undefined || node.pooled || (scene.flags[slot]! & SHOWN) !== SHOWN) return false;
    const shake = this.#shake;
    const r = this.rect;
    this.#rects.rectOf(node, r, shake === null ? 0 : shake.shakeX | 0, shake === null ? 0 : shake.shakeY | 0);
    const rx = r[0]!;
    const ry = r[1]!;
    const rw = r[2]!;
    const rh = r[3]!;
    if (rw <= 0 || rh <= 0) return false;
    // The ring sits outside the rectangle; where that is off the frame it moves onto the frame's edge so it is always seen.
    const x0 = Math.max(0, rx - RING_WIDTH);
    const y0 = Math.max(0, ry - RING_WIDTH);
    const x1 = Math.min(w, rx + rw + RING_WIDTH);
    const y1 = Math.min(h, ry + rh + RING_WIDTH);
    if (x1 <= x0 || y1 <= y0) return false;

    const now = scene.time.now;
    const at = this.#at[0]!;
    if (this.#pick[1] !== slot || this.#pick[0]! < 0 || now - at >= RING_RECHECK_MS || now < at) {
      this.#choose(w, h, read);
      this.#pick[1] = slot;
      this.#at[0] = now;
    }
    const c = this.#pick[0]!;
    const s = c >> 8;
    const i = c & 255;
    const t = RING_WIDTH;
    const list = this.list;
    list.solid(x0, y0, x1 - x0, t, s, i);
    list.solid(x0, y1 - t, x1 - x0, t, s, i);
    list.solid(x0, y0 + t, t, y1 - y0 - 2 * t, s, i);
    list.solid(x1 - t, y0 + t, t, y1 - y0 - 2 * t, s, i);
    return true;
  }

  /**
   * Picks the palette entry with the best worst-case contrast against the pixels around the rectangle. No closures, no sets,
   * no destructuring: it runs a few times a second and must not feed the garbage collector.
   */
  #choose(w: number, h: number, read: (out: Uint32Array) => void): void {
    this.picks++;
    const assets = this.#assets;
    if (this.#pixels.length < w * h) this.#pixels = new Uint32Array(w * h);
    read(this.#pixels);
    this.#count = 0;
    const rx = this.rect[0]!;
    const ry = this.rect[1]!;
    const rw = this.rect[2]!;
    const rh = this.rect[3]!;
    const o = RING_WIDTH + 1;
    for (let x = rx - o; x < rx + rw + o; x++) {
      this.#take(x, ry - o, w, h);
      this.#take(x, ry + rh - 1 + o, w, h);
    }
    for (let y = ry - o; y < ry + rh + o; y++) {
      this.#take(rx - o, y, w, h);
      this.#take(rx + rw - 1 + o, y, w, h);
    }
    for (let x = rx; x < rx + rw; x++) {
      this.#take(x, ry, w, h);
      this.#take(x, ry + rh - 1, w, h);
    }
    for (let y = ry; y < ry + rh; y++) {
      this.#take(rx, y, w, h);
      this.#take(rx + rw - 1, y, w, h);
    }

    const row = assets.lutRow(0);
    const cand = this.#cand;
    const nb = this.#neighbors;
    const count = this.#count;
    const score = this.#score;
    score[1] = -1;
    let best = -1;
    let seen = 0;
    for (let index = 1; index < row.length; index++) {
      const c = row[index]!;
      if (alpha(c) < 128) continue;
      let duplicate = false;
      for (let k = 0; k < seen; k++) {
        if (cand[k] === c) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;
      cand[seen++] = c;
      score[0] = 21;
      for (let k = 0; k < count; k++) {
        const r = contrastRatio(c, nb[k]!);
        if (r < score[0]!) score[0] = r;
      }
      if (score[0]! > score[1]!) {
        score[1] = score[0]!;
        best = index;
      }
    }
    this.#pick[0] = best < 0 ? assets.defaultColor : best;
  }

  /** Adds the opaque color at `x, y` to the neighbor list when it is on the frame and not in the list yet. */
  #take(x: number, y: number, w: number, h: number): void {
    const count = this.#count;
    if (x < 0 || y < 0 || x >= w || y >= h || count === MAX_NEIGHBORS) return;
    const c = this.#pixels[y * w + x]!;
    if (alpha(c) < 128) return;
    const nb = this.#neighbors;
    for (let k = 0; k < count; k++) if (nb[k] === c) return;
    nb[count] = c;
    this.#count = count + 1;
  }
}
/**
 * A backend that draws the focus ring just before the upscale and otherwise is the backend it wraps.
 *
 * @example
 * const wrapped = new FocusRingBackend(backend, ring);
 * renderer.render(wrapped, scene, fx.passes(), scale);
 */
export class FocusRingBackend implements Backend {
  #w = 0;
  #h = 0;
  readonly #read = (out: Uint32Array): void => this.inner.readNative(out);

  constructor(
    readonly inner: Backend,
    readonly ring: FocusRing,
  ) {}

  get kind(): Backend["kind"] {
    return this.inner.kind;
  }
  get canvas(): HTMLCanvasElement {
    return this.inner.canvas;
  }
  get contextLost(): boolean {
    return this.inner.contextLost;
  }
  get diagnostics(): readonly Diagnostic[] {
    return this.inner.diagnostics;
  }
  uploadAtlas(atlas: IndexAtlas): void {
    this.inner.uploadAtlas(atlas);
  }
  patchAtlas(x: number, y: number, w: number, h: number, data: Uint8Array): void {
    this.inner.patchAtlas(x, y, w, h, data);
  }
  setPalette(slot: number, rgba: Uint32Array): void {
    this.inner.setPalette(slot, rgba);
  }
  begin(target: FrameTarget): void {
    this.#w = target.w | 0;
    this.#h = target.h | 0;
    this.inner.begin(target);
  }
  submit(list: DrawList): void {
    this.inner.submit(list);
  }
  post(passes: readonly PostPass[]): void {
    this.inner.post(passes);
  }
  present(scale: number): void {
    if (!this.inner.contextLost && this.ring.prepare(this.#w, this.#h, this.#read)) this.inner.submit(this.ring.list);
    this.inner.present(scale);
  }
  readNative(out: Uint32Array): void {
    this.inner.readNative(out);
  }
  resize(cssW: number, cssH: number, dpr: number): void {
    this.inner.resize(cssW, cssH, dpr);
  }
  dispose(): void {
    this.inner.dispose();
  }
}
