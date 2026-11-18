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
 * - a quad with look bits ({@link LOOK_MASK}) is composited instead: `normal` mixes by alpha, `add`, `multiply` and
 *   `screen` combine with what is below and are then mixed by alpha (see {@link compose}; the WebGL2 blend state matches)
 *
 * It allocates nothing.
 */
import { LUT_WIDTH } from "./backend";
import { BLEND_SHIFT, FLAG, LOOK_MASK, STRIDE, type DrawList } from "./draw-list";

/**
 * One packed pixel (`0xAABBGGRR`) drawn over another with alpha `a` (0..255) and blend `mode` (0 normal, 1 add,
 * 2 multiply, 3 screen). Integer math only; returns an int32.
 *
 * @example
 * compose(0xff000000, 0xffffffff, 128, 0); // mid gray
 */
export function compose(d: number, s: number, a: number, mode: number): number {
  let out = 0;
  for (let sh = 0; sh < 24; sh += 8) {
    const dc = (d >>> sh) & 255;
    const sc = (s >>> sh) & 255;
    let t: number;
    if (mode === 1) {
      t = dc + (((sc * a) / 255) | 0);
      if (t > 255) t = 255;
    } else if (mode === 2) t = dc + (((((((dc * sc) / 255) | 0) - dc) * a) / 255) | 0);
    else if (mode === 3) t = dc + ((((((sc * a) / 255) | 0) * (255 - dc)) / 255) | 0);
    else t = dc + ((((sc - dc) * a) / 255) | 0);
    out |= t << sh;
  }
  const da = d >>> 24;
  return (out | ((da + ((((255 - da) * a) / 255) | 0)) << 24)) | 0;
}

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
  const clips = list.clips;
  const clipCount = list.clipCount;
  let run = -1;
  let cx0 = 0;
  let cy0 = 0;
  let cx1 = w;
  let cy1 = h;
  for (let n = 0; n < count; n++) {
    // Advance to the clip run of this quad.
    while (run + 1 < clipCount && clips[(run + 1) * 5]! <= n) {
      run++;
      const o = run * 5;
      const cw = clips[o + 3]!;
      if (cw < 0) {
        cx0 = 0;
        cy0 = 0;
        cx1 = w;
        cy1 = h;
      } else {
        cx0 = clips[o + 1]!;
        cy0 = clips[o + 2]!;
        cx1 = cx0 + cw;
        cy1 = cy0 + clips[o + 4]!;
        if (cx0 < 0) cx0 = 0;
        if (cy0 < 0) cy0 = 0;
        if (cx1 > w) cx1 = w;
        if (cy1 > h) cy1 = h;
      }
    }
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

    const x0 = qx < cx0 ? cx0 : qx;
    const y0 = qy < cy0 ? cy0 : qy;
    const x1 = qx + qw > cx1 ? cx1 : qx + qw;
    const y1 = qy + qh > cy1 ? cy1 : qy + qh;
    if (x1 <= x0 || y1 <= y0) continue;

    if ((flags & LOOK_MASK) !== 0) {
      // Composited quads take one general path: map every pixel, then blend it over what is there.
      const alpha = 255 - ((flags >> 16) & 255);
      const mode = (flags >> BLEND_SHIFT) & 3;
      if (alpha === 0) continue;
      const span = x1 - x0;
      if (span > cols.length) cols = new Int32Array(span * 2);
      const sX = !tileX && uw !== qw;
      const sY = !tileY && vh !== qh;
      for (let x = x0; x < x1; x++) {
        let dx = x - qx;
        if (flipX) dx = qw - 1 - dx;
        cols[x - x0] = tileX ? dx % uw : sX ? (((2 * dx + 1) * uw) / (2 * qw)) | 0 : dx;
      }
      for (let y = y0; y < y1; y++) {
        let dy = y - qy;
        if (flipY) dy = qh - 1 - dy;
        const sy = tileY ? dy % vh : sY ? (((2 * dy + 1) * vh) / (2 * qh)) | 0 : dy;
        const srcRow = (v + sy) * atlasWidth + u;
        let oi = y * w + x0;
        for (let k = 0; k < span; k++, oi++) {
          let index = override;
          if (!solid) {
            index = atlas[srcRow + cols[k]!]!;
            if (index === 0) continue;
            if (mask) index = override;
          }
          const c = lut[lutBase + index]! | 0;
          if (c >>> 24 !== 0) out[oi] = compose(out[oi]!, c, alpha, mode);
        }
      }
      continue;
    }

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