/**
 * The geometry of the timeline grid: which frames and tracks are on screen, and which cell a point is in. Pure functions of the
 * scroll position and the viewport, so the canvas painter, the pointer handlers and the tests agree, and a timeline of 1000+
 * frames and 100+ tracks costs only what is visible.
 */

/** Height of a track row in CSS pixels (also the minimum target size of WCAG 2.2). */
export const ROW_H = 24;
/** Width of a frame cell in CSS pixels. */
export const CELL_W = 14;
/** Height of the frame ruler. */
export const RULER_H = 26;
/** Frames of out-of-range dither shown after the end of the timeline. */
export const TAIL_CELLS = 16;
/** Every this many frames the ruler has a number and the grid a stronger line. */
export const BEAT = 4;

/** The scroll position and size of the grid's viewport, in CSS pixels. */
export interface GridView {
  scrollX: number;
  scrollY: number;
  width: number;
  height: number;
}

/** The cells on screen, both ends inclusive. `frame1` can be past the end of the timeline (the dithered tail). */
export interface VisibleCells {
  frame0: number;
  frame1: number;
  track0: number;
  track1: number;
}

/** The size of the scrollable content. */
export function contentSize(frames: number, tracks: number): { width: number; height: number } {
  return { width: (frames + TAIL_CELLS) * CELL_W, height: tracks * ROW_H };
}

/**
 * The frames and tracks the viewport shows. Empty ranges (`track1 < track0`) when there are no tracks.
 *
 * @example
 * visibleCells({ scrollX: 0, scrollY: 0, width: 800, height: 240 }, 16, 4); // { frame0: 0, frame1: 57, track0: 0, track1: 3 }
 */
export function visibleCells(view: GridView, frames: number, tracks: number): VisibleCells {
  const lastFrame = frames + TAIL_CELLS - 1;
  const frame0 = Math.max(0, Math.floor(view.scrollX / CELL_W));
  const frame1 = Math.min(lastFrame, Math.floor((view.scrollX + view.width - 1) / CELL_W));
  const track0 = Math.max(0, Math.floor(view.scrollY / ROW_H));
  const track1 = Math.min(tracks - 1, Math.floor((view.scrollY + view.height - 1) / ROW_H));
  return { frame0, frame1, track0, track1 };
}

/** The frame under a viewport x (CSS pixels), not clamped. */
export function frameAtX(view: GridView, x: number): number {
  return Math.floor((x + view.scrollX) / CELL_W);
}

/** The track row under a viewport y, or `-1` outside `0..tracks-1`. */
export function trackAtY(view: GridView, y: number, tracks: number): number {
  const t = Math.floor((y + view.scrollY) / ROW_H);
  return t >= 0 && t < tracks ? t : -1;
}

/** The viewport x of the left edge of a frame's cell. */
export function xOfFrame(view: GridView, frame: number): number {
  return frame * CELL_W - view.scrollX;
}

/** The viewport y of the top of a track's row. */
export function yOfTrack(view: GridView, track: number): number {
  return track * ROW_H - view.scrollY;
}

/** Clamps a frame into `0..frames-1`. */
export function clampFrame(frame: number, frames: number): number {
  return Math.max(0, Math.min(frames - 1, Math.trunc(frame)));
}

/**
 * The scroll position that brings a cell into view with the least movement, or the current one when it is already visible.
 *
 * @example
 * scrollToCell(view, 120, 3, 400, 20);
 */
export function scrollToCell(view: GridView, frame: number, track: number): { scrollX: number; scrollY: number } {
  let { scrollX, scrollY } = view;
  const left = frame * CELL_W;
  if (left < scrollX) scrollX = left;
  else if (left + CELL_W > scrollX + view.width) scrollX = left + CELL_W - view.width;
  const top = track * ROW_H;
  if (top < scrollY) scrollY = top;
  else if (top + ROW_H > scrollY + view.height) scrollY = top + ROW_H - view.height;
  return { scrollX: Math.max(0, scrollX), scrollY: Math.max(0, scrollY) };
}
