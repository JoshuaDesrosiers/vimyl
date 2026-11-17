/**
 * Paint mapping: from a drawn pixel back to the source texel it shows.
 *
 * Painting in place needs the inverse of what the renderer does. A nine-slice stretches or tiles its edges and center, a progress
 * fill stretches its sprite over the filled part of its track, and an animated sprite shows one of its frames. This module has the
 * formulas, and the renderer uses {@link frameOf} from here, so the two cannot drift: `paint-map.test.ts` rasterizes real draw
 * lists (`expandNineSlice` and `rasterize`) and checks, for every drawn pixel, that {@link paintTarget} names the texel that was drawn.
 *
 * Stretching samples at the pixel center, as the rasterizer and the shader do: `s = floor((2 * d + 1) * src / (2 * drawn))`. That is
 * the formula of `raster.ts`, which differs from the mockup's `floor(d * src / drawn)` by half a pixel; the renderer is the reference.
 *
 * Nothing here allocates.
 */
import type { NineSliceRule } from "./nine-slice";

/**
 * `floor(frame)` wrapped into `0..count-1`. A non-finite frame is 0. This is the frame the renderer draws.
 *
 * @example
 * frameOf(5.7, 2); // 1
 * frameOf(-1, 3); // 2
 */
export function frameOf(frame: number, count: number): number {
  if (count <= 1) return 0;
  const f = Math.floor(frame);
  if (!(f === f)) return 0;
  return (((f % count) + count) % count) | 0;
}

/**
 * Source coordinate of destination coordinate `d` when `src` pixels are stretched over `drawn` pixels (nearest sample at the pixel
 * center). Equals `d` when the sizes match.
 *
 * @example
 * stretchAxis(3, 8, 2); // 0
 * stretchAxis(4, 8, 2); // 1
 */
export function stretchAxis(d: number, drawn: number, src: number): number {
  return src === drawn ? d : Math.floor(((2 * d + 1) * src) / (2 * drawn));
}

/**
 * One axis of a nine-slice: the source coordinate that destination coordinate `v` shows, or -1 when nothing is drawn there.
 *
 * `lead` and `trail` are the insets (top and bottom, or left and right). The leading and trailing bands are 1:1 corners (cropped,
 * never scaled, when `drawn` is smaller than the insets). The middle is stretched, or repeated by modulo when `tile` is set.
 * It is the mapping `expandNineSlice` draws.
 *
 * @example
 * // A 8px source with 2px insets, drawn 20px wide.
 * mapAxis(0, 20, 8, 2, 2, false); // 0   (left corner)
 * mapAxis(19, 20, 8, 2, 2, false); // 7  (right corner)
 * mapAxis(10, 20, 8, 2, 2, true); // 2   (tiled middle: 2 + (10 - 2) % 4)
 */
export function mapAxis(v: number, drawn: number, src: number, lead: number, trail: number, tile: boolean): number {
  if (v < 0 || v >= drawn || src <= 0) return -1;
  const a = lead > 0 ? lead : 0;
  const b = trail > 0 ? trail : 0;
  const lw = a < drawn ? a : drawn;
  const rest = drawn - lw;
  const rw = b < rest ? b : rest;
  const mw = rest - rw;
  let s: number;
  if (v < lw) s = v;
  else if (v >= lw + mw) s = src - rw + (v - lw - mw);
  else {
    const midSrc = src - a - b;
    if (midSrc <= 0) return -1;
    const d = v - lw;
    s = a + (tile ? d % midSrc : stretchAxis(d, mw, midSrc));
  }
  // An inset larger than the sprite would read past it; there is no texel to paint there.
  return s < 0 || s >= src ? -1 : s;
}

/** What is drawn for a node that can be painted. */
export interface PaintSurface {
  /** `sprite` draws a frame 1:1, `nineslice` draws by its rule, `progress` stretches the first frame over its filled part. */
  kind: "sprite" | "nineslice" | "progress";
  /** The sprite being drawn right now (a state machine or timeline may have swapped it: `fill_low`). */
  sprite: string;
  /** The node's frame value; {@link frameOf} wraps it. Ignored by `progress`, which always draws frame 0. */
  frame: number;
  frameCount: number;
  srcW: number;
  srcH: number;
  /** Where the sprite is drawn, in artboard pixels: its box, or for `progress` the filled part of the track. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The nine-slice rule (`nineslice` only). Without one the whole sprite is stretched. */
  rule: NineSliceRule | null;
}

/** A texel of a source sprite. */
export interface PaintTarget {
  sprite: string;
  frame: number;
  sx: number;
  sy: number;
}

/**
 * The texel of the source sprite that the artboard pixel `(ax, ay)` shows, or `null` when the surface does not draw there.
 *
 * @example
 * const t = paintTarget({ kind: "sprite", sprite: "ghost", frame: 1, frameCount: 2, srcW: 12, srcH: 12, x: 10, y: 42, w: 12, h: 12, rule: null }, 13, 45);
 * // { sprite: "ghost", frame: 1, sx: 3, sy: 3 }
 */
export function paintTarget(s: PaintSurface, ax: number, ay: number): PaintTarget | null {
  const dx = ax - s.x;
  const dy = ay - s.y;
  if (dx < 0 || dy < 0 || dx >= s.w || dy >= s.h || s.srcW <= 0 || s.srcH <= 0) return null;
  let sx: number;
  let sy: number;
  let frame = 0;
  switch (s.kind) {
    case "sprite":
      frame = frameOf(s.frame, s.frameCount);
      sx = dx < s.srcW ? dx : -1;
      sy = dy < s.srcH ? dy : -1;
      break;
    case "nineslice": {
      frame = frameOf(s.frame, s.frameCount);
      const r = s.rule;
      if (r === null) {
        sx = stretchAxis(dx, s.w, s.srcW);
        sy = stretchAxis(dy, s.h, s.srcH);
      } else {
        sx = mapAxis(dx, s.w, s.srcW, r.left, r.right, r.tile);
        sy = mapAxis(dy, s.h, s.srcH, r.top, r.bottom, r.tile);
      }
      break;
    }
    case "progress":
      sx = stretchAxis(dx, s.w, s.srcW);
      sy = stretchAxis(dy, s.h, s.srcH);
      break;
  }
  return sx < 0 || sy < 0 ? null : { sprite: s.sprite, frame, sx, sy };
}
