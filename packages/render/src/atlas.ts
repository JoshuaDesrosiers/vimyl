/**
 * The palette-indexed sprite atlas.
 *
 * Every sprite frame, glyph and tile lives in one `Uint8Array` of palette indices (one byte per
 * pixel, the CPU copy of the GPU's `R8UI` texture). Index 0 is transparent. Regions are placed
 * with shelf packing (`ShelfAtlas` in `atlas-packer.ts`, tooling) and are never padded: sampling uses
 * integer `texelFetch`, so neighbors cannot bleed into each other.
 */

/**
 * The atlas a renderer draws from: palette indices, one patch call per edit.
 *
 * @example
 * const atlas = new IndexAtlas(256, 32);
 * atlas.patch(3, 4, 1, 1, new Uint8Array([2])); // paint one pixel
 * atlas.get(3, 4); // 2
 */
export class IndexAtlas {
  /** Width in texels. Fixed for the life of the atlas. */
  readonly width: number;
  /** Allocated rows. */
  height: number;
  /** Row-major palette indices, `width * height` bytes. */
  data: Uint8Array;
  /** Increments whenever `data` is reallocated (the atlas grew). */
  version = 0;

  constructor(width = 256, height = 32) {
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.data = new Uint8Array(this.width * this.height);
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
