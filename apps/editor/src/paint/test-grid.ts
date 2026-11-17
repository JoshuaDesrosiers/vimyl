/**
 * TEST-ONLY helpers: pixel grids from text rows, and a stroke over one.
 */
import { CharIndex, type PixelGrid } from "./pixels";
import { Stroke } from "./stroke";

/** A grid from rows of characters (all rows the same length). */
export function gridFrom(rows: readonly string[]): PixelGrid {
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  const data = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = rows[y]!.charCodeAt(x);
  return { w, h, data };
}

/** The rows of a grid as text. */
export function rowsOf(grid: PixelGrid): string[] {
  const out: string[] = [];
  for (let y = 0; y < grid.h; y++) out.push(String.fromCharCode(...grid.data.subarray(y * grid.w, (y + 1) * grid.w)));
  return out;
}

/** `.` is index 0, then `k`, `w`, `r`, `g`, `y` are 1..5. */
export const TEST_PALETTE = { chars: ".kwrgy", indices: [0, 1, 2, 3, 4, 5] };

/** A stroke over the rows. */
export function strokeOn(rows: readonly string[]): Stroke {
  return new Stroke(gridFrom(rows), new CharIndex(TEST_PALETTE));
}

/** A blank `w` x `h` grid of `.`. */
export function blank(w: number, h: number): string[] {
  return Array.from({ length: h }, () => ".".repeat(w));
}

/** The char code of a one-character string. */
export const code = (c: string): number => c.charCodeAt(0);
