/**
 * The `Backend` interface: what the WebGL2 and Canvas2D renderers have in common.
 *
 * Frame protocol: `begin` -> `submit` (once per artboard) -> `post` -> `present`. Both
 * backends produce byte-identical native-resolution pixels; `readNative` returns them.
 */
import type { Diagnostic } from "@griddle/lang";
import type { IndexAtlas } from "./atlas";
import type { DrawList } from "./draw-list";

/** The two implementations. */
export type BackendKind = "webgl2" | "canvas2d";

/** Which backend to create. `"auto"` prefers WebGL2 and falls back to Canvas2D. */
export type BackendChoice = BackendKind | "auto";

/** Palette LUT rows have this many entries (palette indices are bytes). */
export const LUT_WIDTH = 256;

/** Integers a post pass can pass to its shader: `ivec4 u_p[8]`. */
export const PASS_INTS = 32;

/** The native-resolution render target of one frame. */
export interface FrameTarget {
  /** Artboard width in pixels. */
  w: number;
  /** Artboard height in pixels. */
  h: number;
  /** Packed RGBA the target is cleared to (`0` is transparent). */
  clear: number;
}

/**
 * One post-processing pass, as a component hands it to the backend. `name` selects a pass
 * registered with `registerPostPass` (the built-ins are `Scanlines`, `DitherVignette`,
 * `PaletteLock` and `Outline`). `uniforms()` returns up to {@link PASS_INTS} integers and may
 * return the same array every call (the backend copies it).
 *
 * @example
 * const pass: PostPass = { name: "Scanlines", uniforms: () => Int32Array.of(192) };
 */
export interface PostPass {
  readonly name: string;
  uniforms(): Int32Array;
}

/** A pass implementation: a GLSL function and its CPU twin. They must compute the same pixels. */
export interface PostPassDef {
  /**
   * GLSL ES 3.00 source that defines `vec4 griddle_pass(ivec2 px, vec4 src)`. Available: `u_src`
   * (the previous result), `u_lut` (the palette LUT, `texelFetch(u_lut, ivec2(index, slot), 0)`),
   * `u_p[8]` (the `ivec4` uniforms), `u_size` (`ivec2` artboard size), and the helpers
   * `ivec4 griddle_bytes(vec4)` and `vec4 griddle_color(ivec4)` that convert to and from 0..255.
   */
  glsl: string;
  /**
   * The same pass on packed pixels. Reads `src`, writes every pixel of `dst`. `u` holds
   * {@link PASS_INTS} integers (the pass's uniforms, zero padded). `lut` is the palette LUT
   * (`LUT_WIDTH` entries per slot).
   */
  cpu(src: Uint32Array, dst: Uint32Array, w: number, h: number, u: Int32Array, lut: Uint32Array): void;
}

/** Options common to both backends. */
export interface BackendOptions {
  /** Called when the GPU context is lost. The backend skips drawing until it is restored. */
  onContextLost?: () => void;
  /** Called after the backend rebuilt its GPU resources. */
  onContextRestored?: () => void;
}

/**
 * A renderer. Create one with `createBackend`.
 *
 * @example
 * const backend = createBackend(canvas, { backend: "auto" });
 * backend.uploadAtlas(assets.atlas);
 * backend.setPalette(0, assets.lutRow(0));
 * backend.resize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio);
 * backend.begin({ w: 96, h: 64, clear: 0xff2c1c1a });
 * backend.submit(list);
 * backend.post(passes);
 * backend.present(5);
 */
export interface Backend {
  readonly kind: BackendKind;
  /** The output canvas. */
  readonly canvas: HTMLCanvasElement;
  /** True while the GPU context is lost (always false for Canvas2D). */
  readonly contextLost: boolean;
  /** Problems found while running (shader compile errors, unknown passes), oldest first. Capped. */
  readonly diagnostics: readonly Diagnostic[];

  /** Uploads the whole atlas. Call again after the atlas grew (`atlas.version` changed). */
  uploadAtlas(atlas: IndexAtlas): void;
  /** Updates a `w` x `h` block of atlas texels (row-major `data`). A painted pixel is a 1x1 patch. */
  patchAtlas(x: number, y: number, w: number, h: number, data: Uint8Array): void;
  /** Replaces one palette LUT row with up to 256 packed colors. This is the only upload a palette swap costs. */
  setPalette(slot: number, rgba: Uint32Array): void;
  /** Starts a frame: sizes the native target and clears it. */
  begin(target: FrameTarget): void;
  /** Draws the list into the native target (one draw call in WebGL2). */
  submit(list: DrawList): void;
  /** Runs post passes in order on the native target. */
  post(passes: readonly PostPass[]): void;
  /** Upscales the native target by the integer `scale` into the canvas, centered on whole pixels. */
  present(scale: number): void;
  /** Copies the final native-resolution pixels (`w * h` packed colors, row 0 on top) into `out`. */
  readNative(out: Uint32Array): void;
  /** Sets the canvas backing store to `round(css * dpr)` and its CSS size to `backing / dpr`. */
  resize(cssW: number, cssH: number, dpr: number): void;
  /** Releases every resource and listener. The backend must not be used afterwards. */
  dispose(): void;
}
