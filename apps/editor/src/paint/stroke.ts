/**
 * A stroke: the pixels one pointer gesture changed.
 *
 * It owns a working copy of the frame being painted. Every `set` records the pixel's first value (so the stroke can be reverted,
 * which is how line and rectangle tools rubber-band) and grows a dirty rectangle. `flush` pushes that rectangle to the atlas as one
 * patch; the controller calls it once per animation frame, however many samples the pointer produced. When the stroke ends,
 * `net()` is the sparse change list of the one undo command (`paintPixels`).
 *
 * `set` and `flush` allocate nothing in steady state.
 */
import type { PixelChange } from "../model/ops";
import type { CharIndex, PixelGrid, PixelRect } from "./pixels";

/** Where a stroke's pixels go on screen: `x, y` is the sprite-local origin of the `w` x `h` block in `data` (row-major atlas indices). */
export interface AtlasSink {
  patch(x: number, y: number, w: number, h: number, data: Uint8Array): void;
}

/**
 * The pixels of one gesture.
 *
 * @example
 * const stroke = new Stroke(gridOf(sprite, 0)!, new CharIndex(palette));
 * stroke.set(3, 4, "k".charCodeAt(0));
 * stroke.flush(sink);
 * doc.run("Paint", [{ t: "paintPixels", sprite: "ghost", frame: 0, changes: stroke.net() }]);
 */
export class Stroke {
  readonly grid: PixelGrid;
  private readonly before: Uint16Array;
  private readonly seen: Uint8Array;
  private order = new Int32Array(256);
  private count = 0;
  private readonly scratch: Uint8Array;
  private dx0 = 0;
  private dy0 = 0;
  private dx1 = -1;
  private dy1 = -1;

  constructor(
    grid: PixelGrid,
    private readonly index: CharIndex,
  ) {
    this.grid = grid;
    this.before = new Uint16Array(grid.w * grid.h);
    this.seen = new Uint8Array(grid.w * grid.h);
    this.scratch = new Uint8Array(grid.w * grid.h);
  }

  get w(): number {
    return this.grid.w;
  }

  get h(): number {
    return this.grid.h;
  }

  /** The char code at `(x, y)` now, or -1 outside the sprite. */
  get(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.grid.w || y >= this.grid.h ? -1 : this.grid.data[y * this.grid.w + x]!;
  }

  /** The char code the pixel had before the stroke touched it. */
  original(x: number, y: number): number {
    const i = y * this.grid.w + x;
    return this.seen[i] === 1 ? this.before[i]! : this.grid.data[i]!;
  }

  /** Sets a pixel. Returns true when it changed. Outside the sprite is ignored. */
  set(x: number, y: number, code: number): boolean {
    const w = this.grid.w;
    if (x < 0 || y < 0 || x >= w || y >= this.grid.h) return false;
    const i = y * w + x;
    const data = this.grid.data;
    if (data[i] === code) return false;
    if (this.seen[i] === 0) {
      this.seen[i] = 1;
      this.before[i] = data[i]!;
      if (this.count === this.order.length) {
        const next = new Int32Array(this.order.length * 2);
        next.set(this.order);
        this.order = next;
      }
      this.order[this.count++] = i;
    }
    data[i] = code;
    this.mark(x, y);
    return true;
  }

  /** Sets a run of pixels `x0..x1` on row `y` (used by the flood fill, whose pixels are already written to the grid). */
  noteSpan(x0: number, x1: number, y: number, was: number): void {
    const w = this.grid.w;
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      const i = row + x;
      if (this.seen[i] === 0) {
        this.seen[i] = 1;
        this.before[i] = was;
        if (this.count === this.order.length) {
          const next = new Int32Array(this.order.length * 2);
          next.set(this.order);
          this.order = next;
        }
        this.order[this.count++] = i;
      }
    }
    this.mark(x0, y);
    this.mark(x1, y);
  }

  private mark(x: number, y: number): void {
    if (this.dx1 < this.dx0) {
      this.dx0 = this.dx1 = x;
      this.dy0 = this.dy1 = y;
      return;
    }
    if (x < this.dx0) this.dx0 = x;
    if (x > this.dx1) this.dx1 = x;
    if (y < this.dy0) this.dy0 = y;
    if (y > this.dy1) this.dy1 = y;
  }

  /** Puts every touched pixel back to its first value and forgets the touches (the dirty rectangle keeps them, so the next flush repaints). */
  reset(): void {
    const data = this.grid.data;
    const w = this.grid.w;
    for (let k = 0; k < this.count; k++) {
      const i = this.order[k]!;
      if (data[i] !== this.before[i]) {
        data[i] = this.before[i]!;
        this.mark(i % w, (i / w) | 0);
      }
      this.seen[i] = 0;
    }
    this.count = 0;
  }

  /** How many pixels have been touched (some may be back at their first value). */
  get touched(): number {
    return this.count;
  }

  /** The pixels whose value now differs from before the stroke, as `paintPixels` changes. Empty when nothing changed. */
  net(): PixelChange[] {
    const out: PixelChange[] = [];
    const w = this.grid.w;
    const data = this.grid.data;
    for (let k = 0; k < this.count; k++) {
      const i = this.order[k]!;
      if (data[i] !== this.before[i]) out.push({ x: i % w, y: (i / w) | 0, ch: String.fromCharCode(data[i]!) });
    }
    return out;
  }

  /** The rectangle waiting to be pushed to the screen, or `null`. */
  get dirty(): PixelRect | null {
    return this.dx1 < this.dx0 ? null : { x: this.dx0, y: this.dy0, w: this.dx1 - this.dx0 + 1, h: this.dy1 - this.dy0 + 1 };
  }

  /**
   * Pushes the dirty rectangle to `sink` as one block of atlas indices and clears it. Returns false when there was nothing to push.
   */
  flush(sink: AtlasSink): boolean {
    if (this.dx1 < this.dx0) return false;
    const x = this.dx0;
    const y = this.dy0;
    const w = this.dx1 - this.dx0 + 1;
    const h = this.dy1 - this.dy0 + 1;
    const gw = this.grid.w;
    const data = this.grid.data;
    let o = 0;
    for (let row = y; row < y + h; row++) {
      const base = row * gw + x;
      for (let c = 0; c < w; c++) this.scratch[o++] = this.index.of(data[base + c]!);
    }
    this.dx0 = 0;
    this.dy0 = 0;
    this.dx1 = -1;
    this.dy1 = -1;
    sink.patch(x, y, w, h, this.scratch);
    return true;
  }
}
