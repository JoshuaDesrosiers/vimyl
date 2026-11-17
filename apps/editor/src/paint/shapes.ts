/**
 * Pixel shapes: Bresenham lines, rectangles, and mirrored plotting. Each function calls `plot(x, y)` for every pixel and
 * allocates nothing (a stroke can be thousands of pixels long).
 */

/** Receives one pixel. */
export type Plot = (x: number, y: number) => void;

/**
 * Bresenham's line from `(x0, y0)` to `(x1, y1)`, both ends included, with no gaps and no pixel twice.
 *
 * @example
 * line(0, 0, 3, 1, (x, y) => points.push([x, y])); // [0,0] [1,0] [2,1] [3,1]
 */
export function line(x0: number, y0: number, x1: number, y1: number, plot: Plot): void {
  let x = x0 | 0;
  let y = y0 | 0;
  const tx = x1 | 0;
  const ty = y1 | 0;
  const dx = Math.abs(tx - x);
  const dy = -Math.abs(ty - y);
  const sx = x < tx ? 1 : -1;
  const sy = y < ty ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    plot(x, y);
    if (x === tx && y === ty) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/**
 * The rectangle with corners `(x0, y0)` and `(x1, y1)` (any order, both included), as an outline of one pixel or filled.
 *
 * @example
 * rect(1, 1, 3, 3, false, plot); // the 8 pixels around (2, 2)
 */
export function rect(x0: number, y0: number, x1: number, y1: number, filled: boolean, plot: Plot): void {
  const ax = Math.min(x0, x1) | 0;
  const bx = Math.max(x0, x1) | 0;
  const ay = Math.min(y0, y1) | 0;
  const by = Math.max(y0, y1) | 0;
  for (let y = ay; y <= by; y++) {
    if (filled || y === ay || y === by) for (let x = ax; x <= bx; x++) plot(x, y);
    else {
      plot(ax, y);
      if (bx !== ax) plot(bx, y);
    }
  }
}

/**
 * Plots `(x, y)` and its reflections across the middle of a `w` x `h` grid: left-right with `mirrorX`, top-bottom with `mirrorY`.
 * A pixel on the axis is plotted once.
 *
 * @example
 * plotMirrored(4, 4, true, false, 1, 2, plot); // (1,2) and (2,2)
 */
export function plotMirrored(w: number, h: number, mirrorX: boolean, mirrorY: boolean, x: number, y: number, plot: Plot): void {
  plot(x, y);
  const mx = w - 1 - x;
  const my = h - 1 - y;
  if (mirrorX && mx !== x) plot(mx, y);
  if (mirrorY && my !== y) plot(x, my);
  if (mirrorX && mirrorY && mx !== x && my !== y) plot(mx, my);
}
