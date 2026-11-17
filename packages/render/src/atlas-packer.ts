/**
 * Atlas building: shelf packing on top of the runtime atlas. Only tooling (the asset builder, imports) places regions, so
 * a shipped game does not carry this code.
 */
import { IndexAtlas } from "./atlas";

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
 * const atlas = new ShelfAtlas(256);
 * const r = atlas.add(12, 12, pixels)!; // pixels: Uint8Array of 144 palette indices
 * atlas.get(r.x, r.y); // first pixel of the region
 */
export class ShelfAtlas extends IndexAtlas {
  #shelves: Shelf[] = [];
  #usedHeight = 0;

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
}
