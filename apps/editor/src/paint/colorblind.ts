/**
 * Colorblind simulation: an editor-only preview of what the stage looks like with protanopia, deuteranopia or tritanopia.
 *
 * It is a post pass (`ColorblindSim`, registered with `@griddle/render` like the built-in passes, so it has a GLSL body and a CPU twin
 * that agree) that the editor appends after the scene's own passes. The runtime never has it: the stage asks the player for a backend
 * through the `host.createBackend` hook and wraps it in {@link VisionBackend}, which runs the pass on the native-resolution frame just
 * before the integer upscale. Nothing is saved or exported.
 *
 * The matrices are the widely used sRGB approximations (the ones of the common colorblind SVG filters). They work on the gamma-encoded
 * bytes and every row sums to one, so grays stay gray and white stays white. All math is integer (fixed point, 10 bits), so the two
 * backends produce the same pixels.
 */
import { PASS_INTS, registerPostPass, type Backend, type BackendKind, type FrameTarget, type PostPass } from "@griddle/render";
import type { Diagnostic } from "@griddle/lang";
import type { DrawList, IndexAtlas } from "@griddle/render";
import type { VisionMode } from "./vision";

export { VISION_LABELS, VISION_MODES, type VisionMode } from "./vision";

/** The 3x3 matrices in 1/1024 units, row-major (`out = M * [r, g, b]`). Each row sums to 1024. */
export const VISION_MATRICES: Readonly<Record<Exclude<VisionMode, "none">, readonly number[]>> = {
  protanopia: [581, 443, 0, 571, 453, 0, 0, 248, 776],
  deuteranopia: [640, 384, 0, 717, 307, 0, 0, 307, 717],
  tritanopia: [973, 51, 0, 0, 443, 581, 0, 486, 538],
};

/**
 * The simulated color of a packed `r | g << 8 | b << 16 | a << 24` pixel. The reference the pass is tested against.
 *
 * @example
 * simulate("protanopia", 0xff0000ff); // pure red as a protanope sees it
 */
export function simulate(mode: VisionMode, c: number): number {
  if (mode === "none") return c;
  const m = VISION_MATRICES[mode];
  const r = c & 255;
  const g = (c >>> 8) & 255;
  const b = (c >>> 16) & 255;
  const nr = (r * m[0]! + g * m[1]! + b * m[2]! + 512) >> 10;
  const ng = (r * m[3]! + g * m[4]! + b * m[5]! + 512) >> 10;
  const nb = (r * m[6]! + g * m[7]! + b * m[8]! + 512) >> 10;
  return ((c & 0xff000000) | (nb << 16) | (ng << 8) | nr) >>> 0;
}

registerPostPass("ColorblindSim", {
  glsl: `
vec4 griddle_pass(ivec2 px, vec4 src) {
  ivec4 b = griddle_bytes(src);
  int r = (b.r * u_p[0].x + b.g * u_p[0].y + b.b * u_p[0].z + 512) >> 10;
  int g = (b.r * u_p[0].w + b.g * u_p[1].x + b.b * u_p[1].y + 512) >> 10;
  int bl = (b.r * u_p[1].z + b.g * u_p[1].w + b.b * u_p[2].x + 512) >> 10;
  return griddle_color(ivec4(r, g, bl, b.a));
}`,
  cpu(src, dst, w, h, u) {
    const m0 = u[0]!;
    const m1 = u[1]!;
    const m2 = u[2]!;
    const m3 = u[3]!;
    const m4 = u[4]!;
    const m5 = u[5]!;
    const m6 = u[6]!;
    const m7 = u[7]!;
    const m8 = u[8]!;
    let lastIn = 0;
    let lastOut = 0;
    for (let i = 0, n = w * h; i < n; i++) {
      const p = src[i]! | 0;
      if (p === lastIn) {
        dst[i] = lastOut;
        continue;
      }
      const r = p & 255;
      const g = (p >>> 8) & 255;
      const b = (p >>> 16) & 255;
      const nr = (r * m0 + g * m1 + b * m2 + 512) >> 10;
      const ng = (r * m3 + g * m4 + b * m5 + 512) >> 10;
      const nb = (r * m6 + g * m7 + b * m8 + 512) >> 10;
      lastIn = p;
      lastOut = (p & 0xff000000) | (nb << 16) | (ng << 8) | nr;
      dst[i] = lastOut;
    }
  },
});

/**
 * The pass: `mode` picks the matrix. Its `uniforms()` returns the same array every call (the backend copies it).
 *
 * @example
 * const pass = new ColorblindPass();
 * pass.mode = "deuteranopia";
 */
export class ColorblindPass implements PostPass {
  readonly name = "ColorblindSim";
  mode: VisionMode = "none";
  private readonly u = new Int32Array(PASS_INTS);
  private packed: VisionMode = "none";
  private ready = false;

  uniforms(): Int32Array {
    if (!this.ready || this.mode !== this.packed) {
      this.ready = true;
      this.packed = this.mode;
      const m = this.mode === "none" ? [1024, 0, 0, 0, 1024, 0, 0, 0, 1024] : VISION_MATRICES[this.mode];
      for (let i = 0; i < 9; i++) this.u[i] = m[i]!;
    }
    return this.u;
  }
}

/**
 * A backend that forwards everything to another and, in `present`, first runs the colorblind pass on the finished native frame.
 * With the mode `none` it adds nothing. Every other member is a plain forward, so the player cannot tell the difference.
 *
 * @example
 * const backend = new VisionBackend(createBackend(canvas), "protanopia");
 * backend.mode = "none";
 */
export class VisionBackend implements Backend {
  private readonly pass = new ColorblindPass();
  private readonly passes: readonly PostPass[] = [this.pass];

  constructor(
    private readonly inner: Backend,
    mode: VisionMode = "none",
  ) {
    this.pass.mode = mode;
  }

  get mode(): VisionMode {
    return this.pass.mode;
  }

  set mode(m: VisionMode) {
    this.pass.mode = m;
  }

  get kind(): BackendKind {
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
    this.inner.begin(target);
  }
  submit(list: DrawList): void {
    this.inner.submit(list);
  }
  post(passes: readonly PostPass[]): void {
    this.inner.post(passes);
  }
  present(scale: number): void {
    if (this.pass.mode !== "none") this.inner.post(this.passes);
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
