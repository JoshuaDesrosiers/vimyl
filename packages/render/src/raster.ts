/**
 * CPU rasterizer: draws a {@link DrawList} into a packed-pixel buffer.
 *
 * This is the Canvas2D backend's draw path and the reference the WebGL2 shader must match. For
 * every destination pixel `(dx, dy)` of an instance with size `w x h` and source `uw x vh`:
 *
 * - stretch: `sx = floor((2*dx + 1) * uw / (2*w))` (nearest sample at the pixel center; `dx` when `uw == w`)
 * - tile: `sx = dx % uw`
 * - the source pixel is `atlas[(v + sy) * width + (u + sx)]`; index 0 is transparent
 * - SOLID quads skip the atlas; MASK quads replace any non-transparent index with the override
 * - the LUT entry `lut[slot * 256 + index]` is written unless it is fully transparent
 *
 * It allocates nothing.
 */
import { LUT_WIDTH } from "./backend";
import { FLAG, STRIDE, type DrawList } from "./draw-list";

/** Column map scratch of the general path. Grows (rarely) with the widest quad. */
let cols = new Int32Array(256);

/**
 * Draws `list` over the existing contents of `out` (`w * h` packed pixels, row 0 on top).
 *
 * @example
 * out.fill(clear);
 * rasterize(list, atlas.data, atlas.width, lut, out, 96, 64);
 */
export function rasterize(
  list: DrawList,
  atlas: Uint8Array,
  atlasWidth: number,
  lut: Uint32Array,
  out: Uint32Array,
  w: number,
  h: number,
): void {
  const data = list.data;
  const count = list.count;
  for (let n = 0; n < count; n++) {
    const o = n * STRIDE;
    // Every field is converted to int32 once: a Float32Array read is a double, and a double loop counter slows every pixel.
    const qx = data[o]! | 0;
    const qy = data[o + 1]! | 0;
    const qw = data[o + 2]! | 0;
    const qh = data[o + 3]! | 0;
    const u = data[o + 4]! | 0;
    const v = data[o + 5]! | 0;
    const uw = data[o + 6]! | 0;
    const vh = data[o + 7]! | 0;
    const lutBase = (data[o + 8]! | 0) * LUT_WIDTH;
    const flags = data[o + 9]! | 0;
    const override = (flags >> 8) & 255;
    const solid = (flags & FLAG.SOLID) !== 0;
    const mask = (flags & FLAG.MASK) !== 0;
    const tileX = (flags & FLAG.TILE_X) !== 0;
    const tileY = (flags & FLAG.TILE_Y) !== 0;
    const flipX = (flags & FLAG.FLIP_X) !== 0;
    const flipY = (flags & FLAG.FLIP_Y) !== 0;

    const x0 = qx < 0 ? 0 : qx;
    const y0 = qy < 0 ? 0 : qy;
    const x1 = qx + qw > w ? w : qx + qw;
    const y1 = qy + qh > h ? h : qy + qh;

    if (solid) {
      const c = lut[lutBase + override]! | 0; // |0: an int32 store, not a uint32 -> double -> uint32 round trip
      if (c >>> 24 === 0) continue;
      for (let y = y0; y < y1; y++) {
        const row = y * w;
        for (let x = x0; x < x1; x++) out[row + x] = c;
      }
      continue;
    }

    if (!tileX && !tileY && !flipX && !flipY && uw === qw && vh === qh) {
      // 1:1 copy, the common case: no per-pixel mapping.
      const maskColor = mask ? lut[lutBase + override]! | 0 : 0;
      if (mask && maskColor >>> 24 === 0) continue;
      for (let y = y0; y < y1; y++) {
        let si = (v + (y - qy)) * atlasWidth + u + (x0 - qx);
        let oi = y * w + x0;
        if (mask) {
          for (let x = x0; x < x1; x++, si++, oi++) if (atlas[si] !== 0) out[oi] = maskColor;
        } else {
          for (let x = x0; x < x1; x++, si++, oi++) {
            const index = atlas[si]!;
            if (index === 0) continue;
            const c = lut[lutBase + index]! | 0;
            if (c >>> 24 !== 0) out[oi] = c;
          }
        }
      }
      continue;
    }
    // General case: map each destination column once, then each row once.
    const stretchX = !tileX && uw !== qw;
    const stretchY = !tileY && vh !== qh;
    const span = x1 - x0;
    if (span > cols.length) cols = new Int32Array(span * 2);
    for (let x = x0; x < x1; x++) {
      let dx = x - qx;
      if (flipX) dx = qw - 1 - dx;
      cols[x - x0] = tileX ? dx % uw : stretchX ? (((2 * dx + 1) * uw) / (2 * qw)) | 0 : dx;
    }
    for (let y = y0; y < y1; y++) {
      let dy = y - qy;
      if (flipY) dy = qh - 1 - dy;
      const sy = tileY ? dy % vh : stretchY ? (((2 * dy + 1) * vh) / (2 * qh)) | 0 : dy;
      const srcRow = (v + sy) * atlasWidth + u;
      let oi = y * w + x0;
      for (let k = 0; k < span; k++, oi++) {
        let index = atlas[srcRow + cols[k]!]!;
        if (index === 0) continue;
        if (mask) index = override;
        const c = lut[lutBase + index]! | 0;
        if (c >>> 24 !== 0) out[oi] = c;
      }
    }
  }
}