/**
 * Extra cameras: picture-in-picture and minimaps.
 *
 * A `camera` node other than the scene camera that has a `Camera` component renders into a `CameraTarget`: a
 * `width` x `height` buffer of packed pixels with its own scroll (the node's position), clear color and post effects.
 * Targets are rendered on the CPU with the same rasterizer and post passes the Canvas2D backend uses, so their
 * pixels equal what a backend would draw for that view, whichever backend the main view uses. A host shows a
 * target by putting its pixels in a canvas (`ImageData` over `pixels`) or any other surface.
 */
import { PASS_INTS, SceneRenderer, getPostPass, rasterize, type PostPass } from "@griddle/render";
import type { Camera } from "./camera";
import type { FxState } from "./state";

/**
 * One extra camera's picture.
 *
 * @example
 * for (const t of renderCameraTargets(fx)) ctx.putImageData(new ImageData(new Uint8ClampedArray(t.pixels.buffer), t.w, t.h), 0, 0);
 */
export class CameraTarget {
  /** Width and height of the picture in px. */
  w = 0;
  h = 0;
  /** The finished picture, `w * h` packed RGBA pixels, row 0 on top. */
  pixels = new Uint32Array(0);
  readonly #fx: FxState;
  #back = new Uint32Array(0);
  readonly #renderer: SceneRenderer;
  readonly #passes: PostPass[] = [];
  readonly #u = new Int32Array(PASS_INTS);

  constructor(
    fx: FxState,
    readonly camera: Camera,
  ) {
    const assets = fx.assets;
    if (assets === null) throw new Error("a CameraTarget needs the fx state to have assets (call bind or useAssets first)");
    this.#fx = fx;
    this.#renderer = new SceneRenderer(assets);
    this.#renderer.fx = fx;
  }

  /** Packed color the picture clears to: the `Camera.background` char in the current palette, transparent if no palette has it. */
  get background(): number {
    const fx = this.#fx;
    const c = fx.color(this.camera.background.charCodeAt(0));
    return c < 0 || fx.assets === null ? 0 : fx.assets.lutRow(c >> 8)[c & 255]!;
  }

  /**
   * Draws the view of the camera node: the scene from its position, then its enabled post effects. Returns `pixels`.
   * Allocates only when the camera's size changed.
   *
   * @example
   * target.render();
   */
  render(): Uint32Array {
    const fx = this.#fx;
    const assets = fx.assets!;
    const cam = this.camera;
    const w = cam.width | 0;
    const h = cam.height | 0;
    if (w !== this.w || h !== this.h) {
      this.w = w;
      this.h = h;
      this.pixels = new Uint32Array(w * h);
      this.#back = new Uint32Array(w * h);
    }
    const bg = this.background;
    fx.setBackground(bg);
    let src = this.pixels;
    let dst = this.#back;
    src.fill(bg);
    const r = this.#renderer;
    r.draw(fx.scene, cam.node);
    rasterize(r.list, assets.atlas.data, assets.atlas.width, assets.lut, src, w, h);
    const passes = fx.collectPasses(cam.node, this.#passes);
    const u = this.#u;
    for (let i = 0; i < passes.length; i++) {
      const pass = passes[i]!;
      const def = getPostPass(pass.name);
      if (def === undefined) continue;
      u.fill(0);
      u.set(pass.uniforms().subarray(0, PASS_INTS));
      def.cpu(src, dst, w, h, u, assets.lut);
      const t = src;
      src = dst;
      dst = t;
    }
    if (src !== this.pixels) this.pixels.set(src);
    return this.pixels;
  }
}

const targets = new WeakMap<Camera, CameraTarget>();

/**
 * Renders every extra camera (an enabled `Camera` on a node that is not the scene camera) and returns their targets in
 * the order the cameras were enabled. The returned array is reused. Call it after the scene advanced, once per frame.
 *
 * @example
 * for (const t of renderCameraTargets(fx)) show(t.camera.node.id, t.pixels, t.w, t.h);
 */
export function renderCameraTargets(fx: FxState, out: CameraTarget[] = []): CameraTarget[] {
  let n = 0;
  const scene = fx.scene;
  for (let i = 0; i < fx.cameras.length; i++) {
    const cam = fx.cameras[i]!;
    if (cam.node === scene.camera) continue;
    let t = targets.get(cam);
    if (t === undefined) {
      t = new CameraTarget(fx, cam);
      targets.set(cam, t);
    }
    t.render();
    out[n++] = t;
  }
  while (out.length > n) out.pop();
  return out;
}

