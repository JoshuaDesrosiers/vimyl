/**
 * Picks and creates a backend.
 *
 * `"auto"` tries WebGL2 first: a throwaway context must compile the sprite program (so a driver
 * that exposes WebGL2 but cannot run it falls through), and the real context is requested with
 * `failIfMajorPerformanceCaveat` (software rasterizers lose to the Canvas2D path at 96x64).
 * Otherwise it uses Canvas2D. `"webgl2"` and `"canvas2d"` force one and throw
 * {@link BackendUnavailableError} when the platform lacks it. Everything is feature-detected.
 */
import type { Backend, BackendChoice, BackendOptions } from "./backend";
import { Canvas2DBackend, browserEnv, type Canvas2DEnv, type Context2DLike } from "./canvas2d";
import type { GL } from "./gl";
import { WebGL2Backend, probeSpriteProgram } from "./webgl2";

/** Thrown by `createBackend` when the requested backend cannot be created. */
export class BackendUnavailableError extends Error {
  constructor(readonly requested: BackendChoice, reason: string) {
    super(`cannot create the ${requested} backend: ${reason}`);
    this.name = "BackendUnavailableError";
  }
}

/** Options of {@link createBackend}. */
export interface CreateBackendOptions extends BackendOptions {
  /** `"auto"` (default) prefers WebGL2. */
  backend?: BackendChoice;
  /** Canvas2D platform hooks. Defaults to {@link browserEnv}. */
  env?: Canvas2DEnv;
}

const GL_ATTRIBUTES: WebGLContextAttributes = {
  alpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
};

let probed: boolean | null = null;

/**
 * Whether this platform runs the WebGL2 sprite program without a major performance caveat.
 * Cached after the first call. Returns `true` when there is no way to probe (no DOM).
 *
 * @example
 * const useGpu = probeWebGL2();
 */
export function probeWebGL2(): boolean {
  if (probed !== null) return probed;
  let probe: HTMLCanvasElement | OffscreenCanvas | null = null;
  if (typeof OffscreenCanvas === "function") probe = new OffscreenCanvas(1, 1);
  else if (typeof document !== "undefined") probe = document.createElement("canvas");
  if (probe === null) return (probed = true);
  const gl = probe.getContext("webgl2", { ...GL_ATTRIBUTES, failIfMajorPerformanceCaveat: true }) as WebGL2RenderingContext | null;
  if (gl === null) return (probed = false);
  probed = probeSpriteProgram(gl);
  (gl.getExtension("WEBGL_lose_context") as WEBGL_lose_context | null)?.loseContext();
  return probed;
}

/**
 * Creates a backend that draws into `canvas`.
 *
 * @example
 * const backend = createBackend(canvas, { backend: "auto" });
 * console.log(backend.kind); // "webgl2" or "canvas2d"
 */
export function createBackend(canvas: HTMLCanvasElement, options: CreateBackendOptions = {}): Backend {
  const choice = options.backend ?? "auto";
  if (choice === "webgl2" || (choice === "auto" && probeWebGL2())) {
    const gl = canvas.getContext("webgl2", { ...GL_ATTRIBUTES, failIfMajorPerformanceCaveat: choice === "auto" }) as WebGL2RenderingContext | null;
    if (gl !== null) return new WebGL2Backend(canvas, gl as GL, options);
    if (choice === "webgl2") throw new BackendUnavailableError(choice, "WebGL2 is not available");
  }
  const ctx = canvas.getContext("2d") as (CanvasRenderingContext2D & Context2DLike) | null;
  if (ctx === null) throw new BackendUnavailableError(choice, "the canvas has no 2D context (it may already have a WebGL context)");
  return new Canvas2DBackend(canvas, ctx, options.env ?? browserEnv(), options);
}
