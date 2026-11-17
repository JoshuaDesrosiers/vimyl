/**
 * The palette-indexed sprite atlas.
 *
 * Every sprite frame, glyph and tile lives in one `Uint8Array` of palette indices (one byte per
 * pixel, the CPU copy of the GPU's `R8UI` texture). Index 0 is transparent. Regions are placed
 * with shelf packing and are never padded: sampling uses integer `texelFetch`, so neighbors
 * cannot bleed into each other.
 */

/** A rectangle of the atlas, in texels. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Shelf {
  y: number;
  h: number;
  /** Next free x. */
  x: number;
}

/** Smallest power of two that is at least `n` (and at least 1). */
export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/**
 * An index atlas with shelf packing.
 *
 * The atlas has a fixed `width` and a `height` that doubles when the shelves run out. Growing
 * bumps `version`; a backend that sees a new version must re-upload the whole atlas.
 *
 * @example
 * const atlas = new IndexAtlas(256);
 * const r = atlas.add(12, 12, pixels)!; // pixels: Uint8Array of 144 palette indices
 * atlas.get(r.x, r.y); // first pixel of the region
 */
export class IndexAtlas {
  /** Width in texels. Fixed for the life of the atlas. */
  readonly width: number;
  /** Allocated rows. Grows by doubling. */
  height: number;
  /** Row-major palette indices, `width * height` bytes. */
  data: Uint8Array;
  /** Increments whenever `data` is reallocated (the atlas grew). */
  version = 0;

  #shelves: Shelf[] = [];
  #usedHeight = 0;

  constructor(width = 256, height = 32) {
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.data = new Uint8Array(this.width * this.height);
  }

  /** Rows occupied by shelves so far. */
  get used(): number {
    return this.#usedHeight;
  }

  /**
   * Places a `w` x `h` rectangle and copies `pixels` into it (row-major, `w * h` indices; omitted
   * means all transparent). Returns `null` when the rectangle is wider than the atlas or empty.
   * Best-fit by shelf height: the shelf that wastes the fewest rows wins.
   *
   * @example
   * const region = atlas.add(3, 5, glyphPixels);
   */
  add(w: number, h: number, pixels?: Uint8Array): Region | null {
    if (w < 1 || h < 1 || w > this.width) return null;
    let best: Shelf | null = null;
    for (let i = 0; i < this.#shelves.length; i++) {
      const s = this.#shelves[i]!;
      if (s.h >= h && this.width - s.x >= w && (best === null || s.h < best.h)) best = s;
    }
    if (best === null) {
      best = { y: this.#usedHeight, h, x: 0 };
      this.#shelves.push(best);
      this.#usedHeight += h;
      if (this.#usedHeight > this.height) this.#growTo(this.#usedHeight);
    }
    const region: Region = { x: best.x, y: best.y, w, h };
    best.x += w;
    if (pixels !== undefined) this.patch(region.x, region.y, w, h, pixels);
    return region;
  }

  #growTo(rows: number): void {
    let height = this.height;
    while (height < rows) height *= 2;
    const next = new Uint8Array(this.width * height);
    next.set(this.data);
    this.data = next;
    this.height = height;
    this.version++;
  }

  /**
   * Copies `w * h` indices (row-major) into the atlas at `x, y`. Out-of-range parts are ignored.
   *
   * @example
   * atlas.patch(r.x + 2, r.y + 1, 1, 1, new Uint8Array([3])); // paint one pixel
   */
  patch(x: number, y: number, w: number, h: number, src: Uint8Array): void {
    const x0 = Math.max(0, x);
    const x1 = Math.min(this.width, x + w);
    const y1 = Math.min(this.height, y + h);
    if (x1 <= x0) return;
    for (let row = Math.max(0, y); row < y1; row++) {
      const from = (row - y) * w + (x0 - x);
      const to = row * this.width + x0;
      for (let i = 0, n = x1 - x0; i < n; i++) this.data[to + i] = src[from + i]!;
    }
  }

  /** The index at `x, y`, or 0 outside the atlas. */
  get(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.width || y >= this.height ? 0 : this.data[y * this.width + x]!;
  }
}
