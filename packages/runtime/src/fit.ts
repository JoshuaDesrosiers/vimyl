/**
 * How an artboard sits in its container (`fit`). Every mode uses a whole-number scale in device pixels
 * (`.kiro/steering/pixel-rendering.md`); there is no mode that scales by a fraction.
 *
 * - `integer` (default): the canvas is exactly the artboard times the largest whole scale that fits the container.
 * - `contain`: the canvas fills the container and the artboard sits in it at that same whole scale, centered, with the
 *   rest left empty (letterboxed).
 * - `fixed`: a scale you choose (`scale`, default 1), whatever the container is.
 */
import { computeLayout, integerScale, type Layout } from "@griddle/render";

/** The fit modes. */
export type FitMode = "contain" | "integer" | "fixed";

/** The modes, for validating attributes and options. */
export const FIT_MODES: readonly FitMode[] = ["contain", "integer", "fixed"];

/** The CSS size to give the canvas and the layout the renderer and the accessibility mirror use. */
export interface FitPlan {
  cssW: number;
  cssH: number;
  /** The integer scale (same as `layout.scale`). */
  scale: number;
  layout: Layout;
}

/**
 * Plans the canvas for an artboard of `w x h` in a container of `availW x availH` CSS px at `dpr` device pixels per CSS px.
 * A container with no width yet (not laid out, or hidden) gives scale 1. A container with no height is as tall as the
 * canvas needs, so a block container that grows with its content works.
 *
 * @example
 * planFit("integer", 500, 400, 1, 96, 64).scale; // 5
 * planFit("integer", 400, 300, 1.25, 96, 64).scale; // 5 (500 x 375 device px)
 */
export function planFit(fit: FitMode, availW: number, availH: number, dpr: number, w: number, h: number, fixedScale = 1): FitPlan {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  let scale: number;
  if (fit === "fixed") scale = Math.max(1, Math.floor(Number.isFinite(fixedScale) ? fixedScale : 1));
  else if (!(availW > 0)) scale = 1;
  // Device pixels are rounded like the canvas backing store is, so a canvas that was sized by this function always measures back to its scale.
  else scale = integerScale(Math.round(availW * d), availH > 0 ? Math.round(availH * d) : Infinity, w, h);

  // Whole device pixels: the artboard times the scale is the backing store, and the CSS size is that over dpr.
  const fitW = (w * scale) / d;
  const fitH = (h * scale) / d;
  const cssW = fit === "contain" && availW > 0 ? availW : fitW;
  const cssH = fit === "contain" && availH > 0 ? availH : fitH;
  const layout = computeLayout(cssW, cssH, d, w, h);
  // The layout is computed again from the real backing store, so what is drawn is what the canvas can hold.
  return { cssW, cssH, scale: layout.scale, layout };
}
