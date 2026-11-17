/**
 * The Canvas2D backend: the fallback when WebGL2 is missing, and the reference for its pixels.
 *
 * The frame is composed in plain typed arrays. Sprites are rasterized from the index atlas and
 * the palette LUT by `rasterize`, post passes run on `Uint32Array`s, and the result is copied
 * into one native-size `ImageData` and upscaled with `drawImage` (smoothing off). Because the
 * palette is looked up while drawing, a palette swap or a painted pixel invalidates nothing:
 * the next frame simply reads the new LUT or atlas byte.
 */
import type { Diagnostic } from "@griddle/lang";
import type { IndexAtlas } from "./atlas";
import { LUT_WIDTH, PASS_INTS, type Backend, type BackendOptions, type FrameTarget, type PostPass } from "./backend";
import { DiagnosticLog } from "./diagnostic-log";
import type { DrawList } from "./draw-list";
import { getPostPass } from "./post";
import { rasterize } from "./raster";
import { resizeCanvas } from "./layout";

/** The parts of `CanvasRenderingContext2D` this backend uses. */
export type Context2DLike = Pick<CanvasRenderingContext2D, "clearRect" | "drawImage" | "putImageData" | "createImageData"> & {
  imageSmoothingEnabled: boolean;
};

/** A native-size surface the frame is composed on before the upscale. */
export interface Scratch {
  /** What `drawImage` reads. */
  source: CanvasImageSource;
  ctx: Pick<CanvasRenderingContext2D, "putImageData" | "createImageData">;
}

/** Everything platform-specific the backend needs. Tests pass fakes. */
export interface Canvas2DEnv {
  /** Creates a `w` x `h` surface. */
  createScratch(w: number, h: number): Scratch | null;
}

/**
 * The browser environment: a detached `<canvas>` when there is a document (measurably cheaper than
 * an `OffscreenCanvas` for a `putImageData` + `drawImage` every frame), an `OffscreenCanvas` in a
 * worker.
 *
 * @example
 * new Canvas2DBackend(canvas, ctx, browserEnv());
 */
export function browserEnv(): Canvas2DEnv {
  return {
    createScratch(w, h) {
      const c: HTMLCanvasElement | OffscreenCanvas =
        typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h);
      const ctx = c.getContext("2d") as Scratch["ctx"] | null;
      return ctx === null ? null : { source: c, ctx };
    },
  };
}
/** The Canvas2D {@link Backend}. Use `createBackend` unless you hold the 2D context yourself. */
export class Canvas2DBackend implements Backend {
  readonly kind = "canvas2d" as const;
  readonly contextLost = false;
  #log = new DiagnosticLog();
  #atlas: IndexAtlas | null = null;
  #lut = new Uint32Array(LUT_WIDTH * 4);
  #w = 0;
  #h = 0;
  #cur = new Uint32Array(0);
  #other = new Uint32Array(0);
  #scratch: Scratch | null = null;
  #image: ImageData | null = null;
  #image32 = new Uint32Array(0);
  #params = new Int32Array(PASS_INTS);
  #onRestored: () => void;
  #disposed = false;

  readonly #ctx: Context2DLike;
  readonly #env: Canvas2DEnv;
  readonly #options: BackendOptions;

  constructor(readonly canvas: HTMLCanvasElement, ctx: Context2DLike, env: Canvas2DEnv, options: BackendOptions = {}) {
    this.#ctx = ctx;
    this.#env = env;
    this.#options = options;
    this.canvas.style.imageRendering = "pixelated";
    this.#ctx.imageSmoothingEnabled = false;
    this.#onRestored = () => {
      this.#ctx.imageSmoothingEnabled = false;
      this.#options.onContextRestored?.();
    };
    this.canvas.addEventListener("contextrestored", this.#onRestored);
  }

  get diagnostics(): readonly Diagnostic[] {
    return this.#log.items;
  }

  uploadAtlas(atlas: IndexAtlas): void {
    this.#atlas = atlas;
  }

  patchAtlas(x: number, y: number, w: number, h: number, data: Uint8Array): void {
    this.#atlas?.patch(x, y, w, h, data);
  }

  setPalette(slot: number, rgba: Uint32Array): void {
    const need = (slot + 1) * LUT_WIDTH;
    if (need > this.#lut.length) {
      const next = new Uint32Array(Math.max(need, this.#lut.length * 2));
      next.set(this.#lut);
      this.#lut = next;
    }
    const base = slot * LUT_WIDTH;
    const n = Math.min(rgba.length, LUT_WIDTH);
    for (let i = 0; i < n; i++) this.#lut[base + i] = rgba[i]!;
    for (let i = n; i < LUT_WIDTH; i++) this.#lut[base + i] = 0;
  }

  begin(target: FrameTarget): void {
    if (target.w !== this.#w || target.h !== this.#h || this.#image === null) this.#allocate(target.w, target.h);
    // Fill one row with a loop, then double it with `copyWithin`. (`fill(value)` would box a color
    // above 2^30 on every call, and a loop over every pixel is several times slower.)
    const cur = this.#cur;
    const clear = target.clear;
    const w = this.#w;
    for (let i = 0; i < w; i++) cur[i] = clear;
    for (let done = w; done < cur.length; done *= 2) cur.copyWithin(done, 0, Math.min(done, cur.length - done));
  }
  #allocate(w: number, h: number): void {
    this.#w = Math.max(1, w | 0);
    this.#h = Math.max(1, h | 0);
    this.#cur = new Uint32Array(this.#w * this.#h);
    this.#other = new Uint32Array(this.#w * this.#h);
    this.#scratch = this.#env.createScratch(this.#w, this.#h);
    if (this.#scratch === null) {
      this.#log.add("error", "render/no-canvas", "could not create a 2D surface for the native-resolution frame");
      this.#image = null;
      return;
    }
    this.#image = this.#scratch.ctx.createImageData(this.#w, this.#h);
    this.#image32 = new Uint32Array(this.#image.data.buffer, this.#image.data.byteOffset, this.#w * this.#h);
  }

  submit(list: DrawList): void {
    const atlas = this.#atlas;
    if (atlas === null || this.#disposed) return;
    rasterize(list, atlas.data, atlas.width, this.#lut, this.#cur, this.#w, this.#h);
  }

  post(passes: readonly PostPass[]): void {
    for (let i = 0; i < passes.length; i++) {
      const pass = passes[i]!;
      const def = getPostPass(pass.name);
      if (def === undefined) {
        this.#log.add("warning", "render/unknown-pass", `post pass \`${pass.name}\` is not registered and is skipped`, "call registerPostPass first");
        continue;
      }
      const u = pass.uniforms();
      const p = this.#params;
      const n = Math.min(u.length, PASS_INTS);
      for (let k = 0; k < n; k++) p[k] = u[k]!;
      for (let k = n; k < PASS_INTS; k++) p[k] = 0;
      def.cpu(this.#cur, this.#other, this.#w, this.#h, p, this.#lut);
      const t = this.#cur;
      this.#cur = this.#other;
      this.#other = t;
    }
  }

  present(scale: number): void {
    const image = this.#image;
    const scratch = this.#scratch;
    if (image === null || scratch === null) return;
    this.#image32.set(this.#cur);
    scratch.ctx.putImageData(image, 0, 0);
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const s = scale < 1 ? 1 : Math.floor(scale);
    const dw = this.#w * s;
    const dh = this.#h * s;
    this.#ctx.clearRect(0, 0, cw, ch);
    this.#ctx.drawImage(scratch.source, 0, 0, this.#w, this.#h, Math.floor((cw - dw) / 2), Math.floor((ch - dh) / 2), dw, dh);
  }

  readNative(out: Uint32Array): void {
    out.set(this.#cur.length > out.length ? this.#cur.subarray(0, out.length) : this.#cur);
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    resizeCanvas(this.canvas, cssW, cssH, dpr);
    // Resizing resets the 2D state, including smoothing.
    this.#ctx.imageSmoothingEnabled = false;
  }

  dispose(): void {
    this.#disposed = true;
    this.canvas.removeEventListener("contextrestored", this.#onRestored);
    this.#atlas = null;
    this.#image = null;
    this.#scratch = null;
  }
}
