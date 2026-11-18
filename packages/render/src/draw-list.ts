/**
 * The draw list: every quad of one artboard frame in one `Float32Array`.
 *
 * An instance is {@link STRIDE} floats: `x, y, w, h` (destination, whole pixels), `u, v, uw, vh`
 * (source rectangle in the atlas), `slot` (palette LUT row) and `flags`. Integers up to 2^24 are
 * exact in a float, so no precision is lost. Quads are drawn in list order.
 *
 * `flags` holds the {@link FLAG} bits in its low byte (bits 6..7 are the blend mode), an override palette index in
 * bits 8..15 and `255 - alpha` in bits 16..23 (so 0 is opaque and every older list stays valid). All of it stays
 * below 2^24, exact in a float.
 */

/** Floats per instance. */
export const STRIDE = 10;

/** Bits of an instance's `flags`. */
export const FLAG = {
  /** Fill the quad with the palette index in bits 8..15. The atlas is not read. */
  SOLID: 1,
  /** Draw every non-transparent atlas pixel in the palette index of bits 8..15 (glyphs, flashes). */
  MASK: 2,
  /** Repeat the source horizontally (`dx % uw`) instead of stretching it. */
  TILE_X: 4,
  /** Repeat the source vertically. */
  TILE_Y: 8,
  /** Mirror horizontally. */
  FLIP_X: 16,
  /** Mirror vertically. */
  FLIP_Y: 32,
} as const;

/** Blend modes as stored in bits 6..7 of `flags`: 0 normal, 1 add, 2 multiply, 3 screen (the order of core's `BLEND_NAMES`). */
export const BLEND_SHIFT = 6;
/** The bits of `flags` that ask for compositing: the blend mode and the alpha. Zero means a plain opaque copy. */
export const LOOK_MASK = 0xff00c0;

/**
 * The `flags` bits of a node's look: `alpha` 0..255 and `blend` 0..3.
 *
 * @example
 * list.look = lookBits(128, 1); // half-transparent, additive
 */
export function lookBits(alpha: number, blend: number): number {
  return (((255 - alpha) & 255) << 16) | ((blend & 3) << BLEND_SHIFT);
}

/**
 * Packs a palette index into the bits a `flags` value keeps it in.
 *
 * @example
 * list.push(0, 0, 4, 4, 0, 0, 0, 0, 0, FLAG.SOLID | colorBits(3));
 */
export function colorBits(index: number): number {
  return (index & 255) << 8;
}

/**
 * A reusable list of quads. `clear()` each frame and push; the backing array only grows
 * (doubling) when a frame needs more room than any before it, so steady state allocates nothing.
 *
 * @example
 * const list = new DrawList();
 * list.clear();
 * list.solid(2, 3, 10, 1, 0, 5); // 10x1 bar in palette index 5 of LUT row 0
 * backend.submit(list);
 */
export class DrawList {
  /** Instance data. Only the first `count * STRIDE` floats are meaningful. */
  data: Float32Array;
  /** Instances pushed since the last `clear()`. */
  count = 0;
  /** {@link lookBits} added to every quad pushed while set (the renderer sets it per node). `clear()` resets it. */
  look = 0;
  /**
   * Clip runs: `[first, x, y, w, h]` per run, in instance order. From `first` on, quads are clipped to the rectangle (a
   * negative `w` means no clip). Only `clipCount` runs are meaningful; the array only grows.
   */
  clips = new Int32Array(5 * 8);
  clipCount = 0;

  constructor(capacity = 256) {
    this.data = new Float32Array(Math.max(1, capacity) * STRIDE);
  }

  /** Empties the list. Keeps the memory. */
  clear(): void {
    this.count = 0;
    this.look = 0;
    this.clipCount = 0;
  }

  /**
   * Clips the quads pushed from now on to a rectangle (whole pixels); `w < 0` turns clipping off. A run that would start where
   * the previous one does replaces it, and a run equal to the previous one is not added.
   *
   * @example
   * list.clip(10, 10, 40, 12); // children of a clipping node
   * list.clip(0, 0, -1, -1);   // back to no clip
   */
  clip(x: number, y: number, w: number, h: number): void {
    let n = this.clipCount;
    const c = this.clips;
    if (n > 0) {
      const o = (n - 1) * 5;
      if (c[o + 1] === x && c[o + 2] === y && c[o + 3] === w && c[o + 4] === h) return;
      if (c[o] === this.count) n--;
    } else if (w < 0) return;
    let o = n * 5;
    if (o + 5 > c.length) {
      const next = new Int32Array(c.length * 2);
      next.set(c);
      this.clips = next;
    }
    const d = this.clips;
    d[o++] = this.count;
    d[o++] = x;
    d[o++] = y;
    d[o++] = w;
    d[o] = h;
    this.clipCount = n + 1;
  }

  /** Instances the list holds without growing. */
  get capacity(): number {
    return (this.data.length / STRIDE) | 0;
  }

  /**
   * Appends one raw instance. Quads with no area are dropped.
   *
   * @example
   * list.push(10, 42, 12, 12, 0, 0, 12, 12, 0, 0);
   */
  push(x: number, y: number, w: number, h: number, u: number, v: number, uw: number, vh: number, slot: number, flags: number): void {
    if (w <= 0 || h <= 0) return;
    let o = this.count * STRIDE;
    if (o + STRIDE > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    const d = this.data;
    d[o++] = x;
    d[o++] = y;
    d[o++] = w;
    d[o++] = h;
    d[o++] = u;
    d[o++] = v;
    d[o++] = uw;
    d[o++] = vh;
    d[o++] = slot;
    d[o] = flags | this.look;
    this.count++;
  }

  /**
   * A solid rectangle in palette `index` of LUT row `slot`.
   *
   * @example
   * list.solid(0, 54, 96, 10, 0, 2);
   */
  solid(x: number, y: number, w: number, h: number, slot: number, index: number): void {
    this.push(x, y, w, h, 0, 0, 1, 1, slot, FLAG.SOLID | colorBits(index));
  }

  /**
   * An atlas region drawn 1:1 (`flags` may add FLIP_X / FLIP_Y).
   *
   * @example
   * list.sprite(10, 42, 12, 12, region.x, region.y, slot, 0);
   */
  sprite(x: number, y: number, w: number, h: number, u: number, v: number, slot: number, flags: number): void {
    this.push(x, y, w, h, u, v, w, h, slot, flags);
  }

  /**
   * An atlas region drawn as a one-color silhouette in palette `index` (glyphs, hit flashes). The source is `uw x vh`
   * (the quad's own size by default); a bigger quad scales it by whole pixels (text `size=2`).
   *
   * @example
   * list.mask(28, 20, 3, 5, glyph.x, glyph.y, 0, 7);
   * list.mask(28, 20, 6, 10, glyph.x, glyph.y, 0, 7, 3, 5); // the same glyph at twice the size
   */
  mask(x: number, y: number, w: number, h: number, u: number, v: number, slot: number, index: number, uw = w, vh = h): void {
    this.push(x, y, w, h, u, v, uw, vh, slot, FLAG.MASK | colorBits(index));
  }
}
