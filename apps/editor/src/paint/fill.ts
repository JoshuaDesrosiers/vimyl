/**
 * Flood fill: a scanline fill of the 4-connected region of equal pixels. One pass over each row segment, a reused stack, no
 * per-pixel allocation: a 256 x 256 sprite fills in well under 5 ms (`bench/paint.bench.ts`).
 */

/** Seeds waiting to be filled: `x, y` pairs. Grows (rarely) with the most complex region seen; never shrinks. */
let stack = new Int32Array(1024);

/** Receives each filled run: `x0..x1` (both included) on row `y`, whose pixels were `before`. */
export type SpanSink = (x0: number, x1: number, y: number, before: number) => void;

/**
 * Fills the region around `(x, y)` with `value` in place, calling `span` for each filled run. Returns the number of pixels filled
 * (0 when the start is outside or already `value`).
 *
 * @example
 * const n = floodFill(grid.data, grid.w, grid.h, 3, 4, "k".charCodeAt(0), (x0, x1, y) => touched.push([x0, x1, y]));
 */
export function floodFill(data: Uint16Array, w: number, h: number, x: number, y: number, value: number, span: SpanSink): number {
  if (x < 0 || y < 0 || x >= w || y >= h) return 0;
  const target = data[y * w + x]!;
  if (target === value) return 0;
  let top = 0;
  let total = 0;
  stack[top++] = x;
  stack[top++] = y;
  while (top > 0) {
    const sy = stack[--top]!;
    const sx = stack[--top]!;
    const row = sy * w;
    if (data[row + sx] !== target) continue;
    let l = sx;
    while (l > 0 && data[row + l - 1] === target) l--;
    let r = sx;
    while (r < w - 1 && data[row + r + 1] === target) r++;
    for (let i = l; i <= r; i++) data[row + i] = value;
    span(l, r, sy, target);
    total += r - l + 1;
    for (let d = -1; d <= 1; d += 2) {
      const ny = sy + d;
      if (ny < 0 || ny >= h) continue;
      const nrow = ny * w;
      let inRun = false;
      for (let i = l; i <= r; i++) {
        if (data[nrow + i] === target) {
          if (!inRun) {
            if (top + 2 > stack.length) {
              const next = new Int32Array(stack.length * 2);
              next.set(stack);
              stack = next;
            }
            stack[top++] = i;
            stack[top++] = ny;
            inRun = true;
          }
        } else inRun = false;
      }
    }
  }
  return total;
}
