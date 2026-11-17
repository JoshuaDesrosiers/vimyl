/**
 * Integer-scale layout of an artboard inside a canvas, in device pixels.
 *
 * `scale = max(1, floor(min(availW * dpr / w, availH * dpr / h)))`. The canvas backing store is
 * `round(css * dpr)` device pixels, and its CSS size is `backing / dpr`, so the browser maps one
 * backing pixel to one device pixel even at 125% or 150% zoom. Because the scale is an integer
 * of device pixels, every artboard pixel covers exactly `scale x scale` device pixels: no seams,
 * no doubled rows.
 */

/** Result of {@link computeLayout}. All sizes are device pixels except `styleW` and `styleH`. */
export interface Layout {
  /** Backing store width. */
  backingW: number;
  /** Backing store height. */
  backingH: number;
  /** CSS width to set on the canvas (`backingW / dpr`). */
  styleW: number;
  /** CSS height to set on the canvas. */
  styleH: number;
  /** Integer upscale factor, at least 1. */
  scale: number;
  /** Left edge of the artboard in the backing store (whole pixels). */
  offsetX: number;
  /** Top edge of the artboard in the backing store (whole pixels). */
  offsetY: number;
}

/** Backing store size for a CSS size: `round(css * dpr)`, at least 1. */
export function backingSize(css: number, dpr: number): number {
  const v = Math.round(css * dpr);
  return v < 1 ? 1 : v;
}

/**
 * The integer scale that fits a `w` x `h` artboard in `availW` x `availH` device pixels.
 *
 * @example
 * integerScale(500, 400, 96, 64); // 5
 */
export function integerScale(availW: number, availH: number, w: number, h: number): number {
  const s = Math.floor(Math.min(availW / w, availH / h));
  return s < 1 || !Number.isFinite(s) ? 1 : s;
}

/**
 * Computes the backing store, CSS size, integer scale and centered integer offsets.
 *
 * @example
 * // 400x300 CSS px at 1.25 dpr: 500x375 device px, scale 5 for a 96x64 artboard.
 * const l = computeLayout(400, 300, 1.25, 96, 64);
 */
export function computeLayout(availCssW: number, availCssH: number, dpr: number, w: number, h: number): Layout {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const backingW = backingSize(availCssW, d);
  const backingH = backingSize(availCssH, d);
  const scale = integerScale(backingW, backingH, w, h);
  return {
    backingW,
    backingH,
    styleW: backingW / d,
    styleH: backingH / d,
    scale,
    offsetX: Math.floor((backingW - w * scale) / 2),
    offsetY: Math.floor((backingH - h * scale) / 2),
  };
}

/**
 * Sets a canvas's backing store to `round(css * dpr)` device pixels and its CSS size to
 * `backing / dpr`, so the browser maps one backing pixel to one device pixel (no seams at
 * fractional DPR). Returns nothing; both backends call it from `resize`.
 *
 * @example
 * resizeCanvas(canvas, 400, 300, devicePixelRatio);
 */
export function resizeCanvas(canvas: { width: number; height: number; style: { width: string; height: string } }, cssW: number, cssH: number, dpr: number): void {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const bw = backingSize(cssW, d);
  const bh = backingSize(cssH, d);
  canvas.width = bw;
  canvas.height = bh;
  canvas.style.width = `${bw / d}px`;
  canvas.style.height = `${bh / d}px`;
}