/**
 * Pixel selection: a marquee, moving or copying the selected pixels, cut, copy, paste and delete.
 *
 * The selection is a rectangle of sprite pixels. Moving lifts the pixels, leaves transparent behind (unless copying) and stamps
 * them at the new place; transparent pixels of the lifted block never overwrite what is under them. Every action writes into a
 * {@link Stroke}, so it is one undo command like any other stroke.
 */
import type { Mapper } from "./gesture";
import type { PixelGrid, PixelRect, Pt } from "./pixels";
import type { Stroke } from "./stroke";

/** Copied pixels: a block of char codes. */
export interface PixelClip {
  w: number;
  h: number;
  data: Uint16Array;
}

/** The rectangle with corners `a` and `b` (any order, both included), kept inside a `w` x `h` sprite; `null` when nothing is left. */
export function rectBetween(a: Pt, b: Pt, w: number, h: number): PixelRect | null {
  const x0 = Math.max(0, Math.min(a.x, b.x));
  const y0 = Math.max(0, Math.min(a.y, b.y));
  const x1 = Math.min(w - 1, Math.max(a.x, b.x));
  const y1 = Math.min(h - 1, Math.max(a.y, b.y));
  return x1 < x0 || y1 < y0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Whether the pixel is inside the rectangle. */
export function inRect(r: PixelRect, x: number, y: number): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

/**
 * Copies the pixels of `r` (clipped to the grid) out of `grid`.
 *
 * @example
 * const clip = copyPixels(grid, { x: 2, y: 2, w: 4, h: 4 });
 */
export function copyPixels(grid: PixelGrid, r: PixelRect): PixelClip {
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(grid.w, r.x + r.w);
  const y1 = Math.min(grid.h, r.y + r.h);
  const w = Math.max(0, x1 - x0);
  const h = Math.max(0, y1 - y0);
  const data = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = grid.data[(y0 + y) * grid.w + x0 + x]!;
  return { w, h, data };
}

/** Sets every pixel of `r` to `code`. */
export function clearPixels(stroke: Stroke, r: PixelRect, code: number): void {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) stroke.set(x, y, code);
}

/**
 * Writes a clip with its top-left corner at `(ox, oy)`. Pixels equal to `skip` (the transparent char) leave what is below alone;
 * pixels outside the sprite are cut off. Returns the rectangle the clip covers on the sprite, or `null` when none of it does.
 */
export function stampPixels(stroke: Stroke, clip: PixelClip, ox: number, oy: number, skip: number | null): PixelRect | null {
  for (let y = 0; y < clip.h; y++) {
    for (let x = 0; x < clip.w; x++) {
      const code = clip.data[y * clip.w + x]!;
      if (skip !== null && code === skip) continue;
      stroke.set(ox + x, oy + y, code);
    }
  }
  return rectBetween({ x: ox, y: oy }, { x: ox + clip.w - 1, y: oy + clip.h - 1 }, stroke.w, stroke.h);
}

/** What a selection gesture produced. */
export interface SelectResult {
  /** The selection afterwards: a new marquee, the moved block, or `null` (a click with no drag clears it). */
  rect: PixelRect | null;
  /** True when pixels changed (a move or copy). */
  edited: boolean;
}

/**
 * One drag of the select tool: a new marquee, or (when the press is inside the current selection) moving or copying its pixels.
 *
 * @example
 * const g = new SelectGesture(stroke, identity, selection, 46, false);
 * g.down({ x: 2, y: 2 });
 * g.move({ x: 6, y: 5 });
 * const { rect, edited } = g.up();
 */
export class SelectGesture {
  private mode: "none" | "marquee" | "move" = "none";
  private start: Pt = { x: 0, y: 0 };
  private clip: PixelClip | null = null;
  private source: PixelRect | null = null;
  private rect: PixelRect | null;
  private dragged = false;

  /**
   * @param current the selection before the gesture, or `null`.
   * @param transparent the transparent char code, or `null` (moving then copies instead of lifting).
   * @param copy leave the original in place (Alt).
   */
  constructor(
    private readonly stroke: Stroke,
    private readonly map: Mapper,
    private readonly current: PixelRect | null,
    private readonly transparent: number | null,
    private readonly copy: boolean,
  ) {
    this.rect = current;
  }

  /** The selection as it is now (updates while dragging). */
  get selection(): PixelRect | null {
    return this.rect;
  }

  /** Where the pixels are being moved from, or `null` for a marquee. */
  get moving(): boolean {
    return this.mode === "move";
  }

  down(p: Pt): boolean {
    const at = this.map(p.x, p.y, true);
    if (at === null) return false;
    this.start = at;
    this.dragged = false;
    if (this.current !== null && inRect(this.current, at.x, at.y)) {
      this.mode = "move";
      this.source = this.current;
      this.clip = copyPixels(this.stroke.grid, this.current);
    } else {
      this.mode = "marquee";
      this.rect = rectBetween(at, at, this.stroke.w, this.stroke.h);
    }
    return true;
  }

  move(p: Pt): void {
    if (this.mode === "none") return;
    const at = this.map(p.x, p.y, true);
    if (at === null) return;
    if (at.x !== this.start.x || at.y !== this.start.y) this.dragged = true;
    if (this.mode === "marquee") {
      this.rect = rectBetween(this.start, at, this.stroke.w, this.stroke.h);
      return;
    }
    const src = this.source;
    const clip = this.clip;
    if (src === null || clip === null) return;
    const dx = at.x - this.start.x;
    const dy = at.y - this.start.y;
    this.stroke.reset();
    if (!this.copy && this.transparent !== null) clearPixels(this.stroke, src, this.transparent);
    this.rect = stampPixels(this.stroke, clip, src.x + dx, src.y + dy, this.transparent);
  }

  up(): SelectResult {
    const mode = this.mode;
    this.mode = "none";
    if (mode === "marquee") {
      // A click that did not drag is not a one-pixel selection: it clears the selection.
      return { rect: this.dragged ? this.rect : null, edited: false };
    }
    if (mode === "move") return { rect: this.rect, edited: this.stroke.touched > 0 };
    return { rect: this.current, edited: false };
  }

  /** Abandons the gesture: pixels go back, the selection is what it was. */
  cancel(): void {
    this.mode = "none";
    this.stroke.reset();
    this.rect = this.current;
  }
}
