/**
 * Nine-slice expansion.
 *
 * A nine-slice splits a source sprite into a 3x3 grid by four insets and draws it at any size:
 * corners 1:1, edges and center stretched (or tiled). {@link expandNineSlice} turns one request
 * into up to nine quads; {@link NineSliceCache} keeps the result per node so it is recomputed
 * only when the sprite, frame or size changes.
 */
import { FLAG } from "./draw-list";

/** Insets and fill mode of one nine-slice sprite (`nineslice panel { top 2 right 2 bottom 2 left 2 fill stretch }`). */
export interface NineSliceRule {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** `true` repeats edges and center instead of stretching them. */
  tile: boolean;
}

/** Floats per piece in an expansion: `dx, dy, dw, dh, sx, sy, sw, sh, flags`. */
export const PIECE_STRIDE = 9;
/** Most pieces an expansion produces. */
export const MAX_PIECES = 9;

/**
 * Expands a nine-slice into quads, relative to the destination's top-left corner. Writes
 * `PIECE_STRIDE` floats per piece into `out` (at least `MAX_PIECES * PIECE_STRIDE` long) and
 * returns the piece count. Source coordinates are relative to the sprite frame's origin.
 *
 * - When the destination is smaller than the insets, the corners are cropped, never scaled.
 * - When the source has no middle (`left + right >= srcW`), the middle column is not drawn.
 * - The pieces tile the destination exactly: their areas add up to `dw * dh`, with no overlap.
 *
 * @example
 * const out = new Float32Array(MAX_PIECES * PIECE_STRIDE);
 * const n = expandNineSlice(out, { top: 2, right: 2, bottom: 2, left: 2, tile: false }, 8, 8, 62, 20);
 */
export function expandNineSlice(out: Float32Array, rule: NineSliceRule, srcW: number, srcH: number, dw: number, dh: number): number {
  const lw = Math.min(Math.max(0, rule.left), dw);
  const rw = Math.min(Math.max(0, rule.right), dw - lw);
  const mw = dw - lw - rw;
  const th = Math.min(Math.max(0, rule.top), dh);
  const bh = Math.min(Math.max(0, rule.bottom), dh - th);
  const mh = dh - th - bh;
  const midSrcW = srcW - Math.max(0, rule.left) - Math.max(0, rule.right);
  const midSrcH = srcH - Math.max(0, rule.top) - Math.max(0, rule.bottom);

  let n = 0;
  for (let j = 0; j < 3; j++) {
    const ph = j === 0 ? th : j === 1 ? mh : bh;
    const sh = j === 0 ? th : j === 1 ? midSrcH : bh;
    if (ph <= 0 || sh <= 0) continue;
    const py = j === 0 ? 0 : j === 1 ? th : th + mh;
    const sy = j === 0 ? 0 : j === 1 ? Math.max(0, rule.top) : srcH - bh;
    for (let i = 0; i < 3; i++) {
      const pw = i === 0 ? lw : i === 1 ? mw : rw;
      const sw = i === 0 ? lw : i === 1 ? midSrcW : rw;
      if (pw <= 0 || sw <= 0) continue;
      const px = i === 0 ? 0 : i === 1 ? lw : lw + mw;
      const sx = i === 0 ? 0 : i === 1 ? Math.max(0, rule.left) : srcW - rw;
      const o = n * PIECE_STRIDE;
      out[o] = px;
      out[o + 1] = py;
      out[o + 2] = pw;
      out[o + 3] = ph;
      out[o + 4] = sx;
      out[o + 5] = sy;
      out[o + 6] = sw;
      out[o + 7] = sh;
      out[o + 8] = rule.tile && (i === 1 || j === 1) ? FLAG.TILE_X | FLAG.TILE_Y : 0;
      n++;
    }
  }
  return n;
}

/** One cached expansion. */
export interface CachedSlice {
  /** Sprite id (index into the assets' sprite list) the expansion was made for. */
  sprite: number;
  w: number;
  h: number;
  /** Number of valid pieces in `pieces`. */
  count: number;
  pieces: Float32Array;
}

/**
 * Per-node cache of nine-slice expansions, indexed by the node's scene slot. A lookup with the
 * same sprite and size returns the stored pieces without computing anything.
 *
 * @example
 * const cache = new NineSliceCache();
 * const slice = cache.get(node.slot, spriteId, rule, sw, sh, 62, 20);
 */
export class NineSliceCache {
  #entries: (CachedSlice | undefined)[] = [];
  /** How many expansions were computed (not served from the cache). For tests and benches. */
  computed = 0;

  get(slot: number, sprite: number, rule: NineSliceRule, srcW: number, srcH: number, dw: number, dh: number): CachedSlice {
    let e = this.#entries[slot];
    if (e === undefined) {
      e = { sprite: -1, w: -1, h: -1, count: 0, pieces: new Float32Array(MAX_PIECES * PIECE_STRIDE) };
      this.#entries[slot] = e;
    }
    if (e.sprite !== sprite || e.w !== dw || e.h !== dh) {
      e.count = expandNineSlice(e.pieces, rule, srcW, srcH, dw, dh);
      e.sprite = sprite;
      e.w = dw;
      e.h = dh;
      this.computed++;
    }
    return e;
  }

  /** Forgets every entry (call after sprites or rules changed). */
  clear(): void {
    this.#entries.length = 0;
  }
}
