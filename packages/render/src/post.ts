/**
 * Post passes: the registry and the four built-ins.
 *
 * A pass is a GLSL fragment function plus a CPU twin. Both work in integers only (bytes in,
 * bytes out, integer uniforms), so the two backends cannot differ by a rounding mode. Floats
 * from component fields (`strength`, `radius`) are quantized once, on the CPU, in `uniforms()`.
 */
import { ZERO_SPAN, diag, type Diagnostic } from "@griddle/lang";
import { LUT_WIDTH, PASS_INTS, type PostPass, type PostPassDef } from "./backend";

const registry = new Map<string, PostPassDef>();

/**
 * Registers (or replaces) a post pass under `name`. Returns a diagnostic when the definition
 * cannot work, `null` otherwise. Backends cache compiled shaders per definition, so replacing a
 * pass recompiles only that pass.
 *
 * @example
 * registerPostPass("Invert", {
 *   glsl: "vec4 griddle_pass(ivec2 px, vec4 src) { return vec4(1.0 - src.rgb, src.a); }",
 *   cpu(src, dst, w, h) { for (let i = 0; i < w * h; i++) dst[i] = (src[i]! ^ 0x00ffffff) >>> 0; },
 * });
 */
export function registerPostPass(name: string, def: PostPassDef): Diagnostic | null {
  if (name.length === 0) return diag("error", "render/bad-pass", "a post pass needs a name", ZERO_SPAN);
  if (!/vec4\s+griddle_pass\s*\(\s*ivec2\s+\w+\s*,\s*vec4\s+\w+\s*\)/.test(def.glsl)) {
    return diag(
      "error",
      "render/bad-pass",
      `post pass \`${name}\` must define \`vec4 griddle_pass(ivec2 px, vec4 src)\``,
      ZERO_SPAN,
      "see PostPassDef.glsl",
    );
  }
  registry.set(name, def);
  return null;
}

/** The definition registered under `name`, or `undefined`. */
export function getPostPass(name: string): PostPassDef | undefined {
  return registry.get(name);
}

/** Names of every registered pass. */
export function postPassNames(): string[] {
  return [...registry.keys()];
}

// ---------------------------------------------------------------- Scanlines

/** Fixed-point denominator of the scanline darkening (`256` = unchanged). */
const SCAN_ONE = 256;

registerPostPass("Scanlines", {
  glsl: `
vec4 griddle_pass(ivec2 px, vec4 src) {
  if ((px.y & 1) == 0) return src;
  ivec4 b = griddle_bytes(src);
  b.rgb = (b.rgb * u_p[0].x + 128) >> 8;
  return griddle_color(b);
}`,
  cpu(src, dst, w, h, u) {
    dst.set(src);
    const m = u[0]!;
    // Flat areas repeat a pixel, so the last answer is reused. (`| 0` keeps colors int32: a uint32 above 2^31 is a double in JavaScript, and much slower in a hot loop.)
    let lastIn = 0;
    let lastOut = 0;
    for (let y = 1; y < h; y += 2) {
      for (let i = y * w, end = i + w; i < end; i++) {
        const p = src[i]! | 0;
        if (p === lastIn) {
          dst[i] = lastOut;
          continue;
        }
        const r = ((p & 255) * m + 128) >> 8;
        const g = (((p >>> 8) & 255) * m + 128) >> 8;
        const b = (((p >>> 16) & 255) * m + 128) >> 8;
        lastIn = p;
        lastOut = (p & 0xff000000) | (b << 16) | (g << 8) | r;
        dst[i] = lastOut;
      }
    }
  },});

/**
 * Darkens every odd row by `strength` (0..1).
 *
 * @example
 * const pass = new ScanlinesPass(0.18);
 */
export class ScanlinesPass implements PostPass {
  readonly name = "Scanlines";
  strength: number;
  private readonly u = new Int32Array(PASS_INTS);
  private packed = Number.NaN;
  constructor(strength = 0.25) {
    this.strength = strength;
  }
  uniforms(): Int32Array {
    if (this.strength !== this.packed) {
      this.packed = this.strength;
      this.u[0] = SCAN_ONE - Math.floor(Math.min(Math.max(this.strength, 0), 1) * SCAN_ONE + 0.5);
    }
    return this.u;
  }
}

// ---------------------------------------------------------------- DitherVignette

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

/** The pixels the vignette fades for one size and threshold set, kept between frames (they only change with the parameters). */
const vignette = { w: 0, h: 0, key: new Int32Array(16), faded: new Int32Array(0), count: 0 };

registerPostPass("DitherVignette", {
  glsl: `
const int BAYER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
vec4 griddle_pass(ivec2 px, vec4 src) {
  int ax = abs(2 * px.x - (u_size.x - 1)) * 16384 / max(u_size.x - 1, 1);
  int ay = abs(2 * px.y - (u_size.y - 1)) * 16384 / max(u_size.y - 1, 1);
  int d2 = ax * ax + ay * ay;
  int b = BAYER[((px.y & 3) << 2) | (px.x & 3)];
  if (d2 <= u_p[b >> 2][b & 3]) return src;
  ivec4 s = griddle_bytes(src);
  return griddle_color(ivec4(u_p[4].xyz, s.a));
}`,
  cpu(src, dst, w, h, u) {
    dst.set(src);
    const v = vignette;
    let fresh = v.w === w && v.h === h;
    for (let k = 0; fresh && k < 16; k++) if (v.key[k] !== u[k]) fresh = false;
    if (!fresh) {
      if (v.faded.length < w * h) v.faded = new Int32Array(w * h);
      v.w = w;
      v.h = h;
      v.count = 0;
      for (let k = 0; k < 16; k++) v.key[k] = u[k]!;
      const wm = Math.max(w - 1, 1);
      const hm = Math.max(h - 1, 1);
      for (let y = 0; y < h; y++) {
        const ay = ((Math.abs(2 * y - (h - 1)) * 16384) / hm) | 0;
        const ay2 = ay * ay;
        for (let x = 0; x < w; x++) {
          const ax = ((Math.abs(2 * x - (w - 1)) * 16384) / wm) | 0;
          if (ax * ax + ay2 > u[BAYER[((y & 3) << 2) | (x & 3)]!]!) v.faded[v.count++] = y * w + x;
        }
      }
    }
    const faded = v.faded;
    const rgb = (u[18]! << 16) | (u[17]! << 8) | u[16]!;
    for (let k = 0, n = v.count; k < n; k++) {
      const i = faded[k]!;
      dst[i] = (src[i]! & 0xff000000) | rgb;
    }
  },
});
/**
 * Ordered-dither (Bayer 4x4) fade to a color toward the corners. `radius` is the distance from
 * the center (0 = center, 1 = edge midpoints, 1.41 = corners) where the fade starts; `softness`
 * is how far the dither band reaches beyond it. Distances are fixed-point (Q14), so both
 * backends agree exactly.
 *
 * @example
 * const pass = new DitherVignettePass(0.7, 0.6, 0xff2c1c1a);
 */
export class DitherVignettePass implements PostPass {
  readonly name = "DitherVignette";
  radius: number;
  softness: number;
  /** Packed color the fade goes to (the palette's darkest). */
  color: number;
  private readonly u = new Int32Array(PASS_INTS);
  private packedRadius = Number.NaN;
  private packedSoftness = Number.NaN;
  private packedColor = -1;
  constructor(radius = 0.7, softness = 0.6, color = 0xff000000) {
    this.radius = radius;
    this.softness = softness;
    this.color = color;
  }
  uniforms(): Int32Array {
    // Quantizing is float math; do it only when a field changed, not on every frame.
    if (this.radius === this.packedRadius && this.softness === this.packedSoftness && this.color === this.packedColor) return this.u;
    this.packedRadius = this.radius;
    this.packedSoftness = this.softness;
    this.packedColor = this.color;
    // Math.min/max inline; a helper returning a double would be boxed on the heap on every frame.
    const radius = Math.min(Math.max(this.radius, 0), 2);
    const soft = Math.min(Math.max(this.softness, 0.01), 2);
    // Threshold k fires where distance > radius + soft * (k + 0.5) / 16. Distances above 1.5
    // never occur (the corner is 1.414), so capping keeps the Q28 square inside int32.
    for (let k = 0; k < 16; k++) {
      const edge = Math.min(radius + (soft * (k + 0.5)) / 16, 1.5);
      this.u[k] = Math.floor(edge * edge * 268435456);
    }
    // Inline shifts: a function call with a color above 2^30 could box it on every frame.
    const c = this.color;
    this.u[16] = c & 255;
    this.u[17] = (c >>> 8) & 255;
    this.u[18] = (c >>> 16) & 255;
    return this.u;
  }
}

// ---------------------------------------------------------------- PaletteLock

const LOCK_SLOTS = 1024;
const lockKeys = new Int32Array(LOCK_SLOTS);
const lockVals = new Int32Array(LOCK_SLOTS);
const lockSeen = new Uint8Array(LOCK_SLOTS);

registerPostPass("PaletteLock", {
  glsl: `
vec4 griddle_pass(ivec2 px, vec4 src) {
  ivec4 b = griddle_bytes(src);
  if (b.a == 0) return src;
  int best = 0x7fffffff;
  vec4 pick = src;
  for (int i = 1; i < 256; i++) {
    vec4 c = texelFetch(u_lut, ivec2(i, u_p[0].x), 0);
    if (c.a == 0.0) break;
    ivec3 e = ivec3(c.rgb * 255.0 + 0.5) - b.rgb;
    int d = e.r * e.r + e.g * e.g + e.b * e.b;
    if (d < best) { best = d; pick = c; }
  }
  return vec4(pick.rgb, src.a);
}`,
  cpu(src, dst, w, h, u, lut) {
    const base = u[0]! * LUT_WIDTH;
    const n = w * h;
    // Scenes use few distinct colors and flat areas, so answers are remembered: the previous pixel's,
    // and a small direct-mapped table per call. (Colors stay int32 with `| 0`; see ScanlinesPass.)
    const keys = lockKeys;
    const vals = lockVals;
    const seen = lockSeen;
    seen.fill(0);
    let lastIn = 0;
    let lastOut = 0;
    for (let i = 0; i < n; i++) {
      const p = src[i]! | 0;
      if (p === lastIn) {
        dst[i] = lastOut;
        continue;
      }
      if (p >>> 24 === 0) {
        dst[i] = p;
        lastIn = p;
        lastOut = p;
        continue;
      }
      const slot = (p ^ (p >>> 15) ^ (p >>> 7)) & (LOCK_SLOTS - 1);
      let out: number;
      if (seen[slot] !== 0 && keys[slot] === p) {
        out = vals[slot]!;
      } else {
        const r = p & 255;
        const g = (p >>> 8) & 255;
        const b = (p >>> 16) & 255;
        let best = 0x7fffffff;
        let pick = p;
        for (let k = 1; k < LUT_WIDTH; k++) {
          const c = lut[base + k]! | 0;
          if (c >>> 24 === 0) break;
          const er = (c & 255) - r;
          const eg = ((c >>> 8) & 255) - g;
          const eb = ((c >>> 16) & 255) - b;
          const d = er * er + eg * eg + eb * eb;
          if (d < best) {
            best = d;
            pick = c;
          }
        }
        out = (p & 0xff000000) | (pick & 0x00ffffff);
        seen[slot] = 1;
        keys[slot] = p;
        vals[slot] = out;
      }
      lastIn = p;
      lastOut = out;
      dst[i] = out;
    }
  },});

/**
 * Snaps every pixel to the nearest color (squared RGB distance, first wins) of one palette's LUT row.
 *
 * @example
 * const pass = new PaletteLockPass(assets.paletteSlot("sweetie"));
 */
export class PaletteLockPass implements PostPass {
  readonly name = "PaletteLock";
  /** LUT row of the palette to lock to. */
  slot: number;
  private readonly u = new Int32Array(PASS_INTS);
  constructor(slot = 0) {
    this.slot = slot;
  }
  uniforms(): Int32Array {
    this.u[0] = this.slot;
    return this.u;
  }
}

// ---------------------------------------------------------------- Outline

registerPostPass("Outline", {
  glsl: `
bool griddle_is_bg(ivec2 q) { return griddle_bytes(texelFetch(u_src, q, 0)) == u_p[0]; }
vec4 griddle_pass(ivec2 px, vec4 src) {
  if (!griddle_is_bg(px)) return src;
  bool edge = (px.x > 0 && !griddle_is_bg(px - ivec2(1, 0)))
    || (px.x < u_size.x - 1 && !griddle_is_bg(px + ivec2(1, 0)))
    || (px.y > 0 && !griddle_is_bg(px - ivec2(0, 1)))
    || (px.y < u_size.y - 1 && !griddle_is_bg(px + ivec2(0, 1)));
  if (!edge) return src;
  return griddle_color(ivec4(u_p[1].xyz, 255));
}`,
  cpu(src, dst, w, h, u) {
    dst.set(src);
    // int32 colors (`| 0`) keep the pixel loops off the slower uint32-as-double path.
    const bg = (u[3]! << 24) | (u[2]! << 16) | (u[1]! << 8) | u[0]!;
    const ink = 0xff000000 | (u[6]! << 16) | (u[5]! << 8) | u[4]!;
    const lastRow = h - 1;
    const lastCol = w - 1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        if ((src[i]! | 0) !== bg) continue;
        if (
          (x > 0 && (src[i - 1]! | 0) !== bg) ||
          (x < lastCol && (src[i + 1]! | 0) !== bg) ||
          (y > 0 && (src[i - w]! | 0) !== bg) ||
          (y < lastRow && (src[i + w]! | 0) !== bg)
        ) {
          dst[i] = ink;
        }
      }
    }
  },});

/**
 * Draws a 1 px outline in `color` on background pixels that touch a non-background pixel (4-neighborhood).
 * A pixel is background when it equals `background` exactly.
 *
 * @example
 * const pass = new OutlinePass(0xff2c1c1a, 0xff5d275d);
 */
export class OutlinePass implements PostPass {
  readonly name = "Outline";
  /** Packed color of the artboard background (the frame's clear color). */
  background: number;
  /** Packed color of the outline. */
  color: number;
  private readonly u = new Int32Array(PASS_INTS);
  private packedBg = -1;
  private packedColor = -1;
  constructor(background = 0, color = 0xffffffff) {
    this.background = background;
    this.color = color;
  }
  uniforms(): Int32Array {
    const b = this.background;
    const c = this.color;
    if (b === this.packedBg && c === this.packedColor) return this.u;
    this.packedBg = b;
    this.packedColor = c;
    this.u[0] = b & 255;
    this.u[1] = (b >>> 8) & 255;
    this.u[2] = (b >>> 16) & 255;
    this.u[3] = b >>> 24;
    this.u[4] = c & 255;
    this.u[5] = (c >>> 8) & 255;
    this.u[6] = (c >>> 16) & 255;
    return this.u;
  }
}
