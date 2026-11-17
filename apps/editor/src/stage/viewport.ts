/**
 * The stage's view of the artboard: an integer zoom (device pixels per artboard pixel), a pan in whole device pixels, and
 * the conversions between the stage's CSS coordinates and artboard pixels. Zoom is always a whole number so the artboard
 * is never scaled unevenly (pixel-rendering.md).
 */

/** Zoom limits. */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 48;
/** The grid shows from this zoom up (design: grid at zoom 6 and above). */
export const GRID_MIN_ZOOM = 6;

/** The view of the artboard. `panX`/`panY` are the board's top-left corner in device pixels, from the stage's top-left. */
export interface View {
  zoom: number;
  panX: number;
  panY: number;
  dpr: number;
}

/** Clamps a zoom to whole numbers in range. */
export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(Number.isFinite(z) ? z : MIN_ZOOM)));
}

/**
 * The largest whole zoom at which the artboard fits the stage with a margin, per `pixel-rendering.md`:
 * `max(1, floor(min(availW * dpr / w, availH * dpr / h)))`.
 *
 * @example
 * fitZoom(800, 500, 96, 64, 1); // 7
 */
export function fitZoom(availCssW: number, availCssH: number, w: number, h: number, dpr: number, marginCss = 24): number {
  if (w <= 0 || h <= 0) return 1;
  const aw = Math.max(0, availCssW - marginCss * 2) * dpr;
  const ah = Math.max(0, availCssH - marginCss * 2) * dpr;
  return clampZoom(Math.max(1, Math.floor(Math.min(aw / w, ah / h))));
}

/** The pan that centers the board in the stage, in whole device pixels. */
export function centerPan(availCssW: number, availCssH: number, w: number, h: number, zoom: number, dpr: number): { panX: number; panY: number } {
  return { panX: Math.round((availCssW * dpr - w * zoom) / 2), panY: Math.round((availCssH * dpr - h * zoom) / 2) };
}

/** The next zoom in a direction (whole steps; one step is one device pixel per artboard pixel). */
export function stepZoom(zoom: number, dir: 1 | -1): number {
  return clampZoom(zoom + dir);
}

/** The direction of a Ctrl+wheel gesture: wheel up zooms in. `null` when Ctrl is not held (the wheel scrolls). */
export function wheelDirection(e: { deltaY: number; ctrlKey: boolean; metaKey?: boolean }): 1 | -1 | null {
  if (!e.ctrlKey && e.metaKey !== true) return null;
  if (e.deltaY === 0) return null;
  return e.deltaY < 0 ? 1 : -1;
}

/**
 * Changes the zoom keeping the artboard point under the anchor (a CSS point in the stage) where it is.
 *
 * @example
 * const next = zoomAround(view, 8, cursorX, cursorY);
 */
export function zoomAround(view: View, zoom: number, anchorCssX: number, anchorCssY: number): View {
  const z = clampZoom(zoom);
  if (z === view.zoom) return view;
  const ax = anchorCssX * view.dpr;
  const ay = anchorCssY * view.dpr;
  // The artboard coordinate under the anchor, in (fractional) artboard pixels.
  const u = (ax - view.panX) / view.zoom;
  const v = (ay - view.panY) / view.zoom;
  return { zoom: z, dpr: view.dpr, panX: Math.round(ax - u * z), panY: Math.round(ay - v * z) };
}

/** Moves the view by a pointer drag, in CSS pixels, snapped to whole device pixels. */
export function panBy(view: View, dxCss: number, dyCss: number): View {
  return { ...view, panX: view.panX + Math.round(dxCss * view.dpr), panY: view.panY + Math.round(dyCss * view.dpr) };
}

/** The artboard pixel under a CSS point of the stage (whole numbers; may lie outside the board). */
export function cssToArt(view: View, cssX: number, cssY: number): { x: number; y: number } {
  return { x: Math.floor((cssX * view.dpr - view.panX) / view.zoom), y: Math.floor((cssY * view.dpr - view.panY) / view.zoom) };
}

/** The fractional artboard coordinate under a CSS point (for handle hit-tests). */
export function cssToArtExact(view: View, cssX: number, cssY: number): { x: number; y: number } {
  return { x: (cssX * view.dpr - view.panX) / view.zoom, y: (cssY * view.dpr - view.panY) / view.zoom };
}

/** The CSS position and size of the board inside the stage. */
export function boardCss(view: View, w: number, h: number): { left: number; top: number; width: number; height: number } {
  return { left: view.panX / view.dpr, top: view.panY / view.dpr, width: (w * view.zoom) / view.dpr, height: (h * view.zoom) / view.dpr };
}

/** The zoom as a percentage for the space bar: 600%. */
export function zoomLabel(zoom: number): string {
  return `${zoom * 100}%`;
}

/**
 * The movement of a pointer in whole artboard pixels: the device-pixel travel divided by the zoom, rounded. Moving a node
 * therefore always lands on a whole pixel.
 */
export function artDelta(view: View, fromCssX: number, fromCssY: number, toCssX: number, toCssY: number): { dx: number; dy: number } {
  return { dx: Math.round(((toCssX - fromCssX) * view.dpr) / view.zoom), dy: Math.round(((toCssY - fromCssY) * view.dpr) / view.zoom) };
}
