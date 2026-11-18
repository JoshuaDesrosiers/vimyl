/**
 * Paints the timeline grid and its ruler on canvases, at device pixels with `fillRect` only: every edge falls on a whole device
 * pixel, so lines and diamonds are crisp at any device pixel ratio (`pixel-rendering.md`). Black and white only. The playhead is not
 * drawn here: it is a DOM element moved with a transform, so scrubbing never repaints the grid.
 */
import type { TimelineNode } from "@griddle/lang";
import { keyId, indexAtOrBefore, type KeyRef } from "./timeline-model";
import { BEAT, CELL_W, ROW_H, RULER_H, visibleCells, xOfFrame, yOfTrack, type GridView } from "./grid-layout";

/** The drawing calls the painters use; a `CanvasRenderingContext2D` satisfies it. */
export interface DrawCtx {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  font?: string;
  textBaseline?: CanvasTextBaseline;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillText?(text: string, x: number, y: number): void;
  createPattern?(image: CanvasImageSource, repetition: string | null): CanvasPattern | null;
}

/** What the grid shows besides the timeline. */
export interface GridModel {
  timeline: TimelineNode;
  /** Ids (`track:frame`) of the selected keys. */
  selected: ReadonlySet<string>;
  /** A key drag in progress: where the keys would land, drawn as outlines. */
  drag: { refs: readonly KeyRef[]; delta: number; copy: boolean } | null;
}

/**
 * The accent of a track by the property it animates (the IDE accents of tokens.css: one color per kind everywhere): position
 * cyan, size blue, frame and sprite yellow, colors and visibility pink, text green, opacity purple, values orange.
 */
export function trackColor(prop: string): string {
  switch (prop) {
    case "x":
    case "y":
      return "#7dcfff";
    case "w":
    case "h":
      return "#8aadf4";
    case "frame":
    case "sprite":
      return "#f9e2af";
    case "fill":
    case "color":
    case "visible":
      return "#ff7ab2";
    case "text":
    case "align":
      return "#a6e3a1";
    case "opacity":
      return "#c099ff";
    default:
      return "#ffb46b";
  }
}

/** The grid's ink and paper (the light theme's foreground and background). A selected key is ink with a paper core. */
export const INK = "#1d2129";
export const PAPER = "#ffffff";

/** The size of a diamond key in CSS pixels (odd, so it has a center pixel). */
export const KEY_SIZE = 9;

/** A diamond centered on the cell of `frame` in row `track`, as horizontal bars, one per CSS pixel row. */
function diamond(ctx: DrawCtx, s: number, cx: number, cy: number, hollow: boolean, r = (KEY_SIZE - 1) / 2): void {
  for (let dy = -r; dy <= r; dy++) {
    const half = r - Math.abs(dy);
    const y = Math.round((cy + dy) * s);
    const h = Math.max(1, Math.round((cy + dy + 1) * s) - y);
    const x0 = Math.round((cx - half) * s);
    const x1 = Math.round((cx + half + 1) * s);
    if (!hollow) {
      ctx.fillRect(x0, y, x1 - x0, h);
      continue;
    }
    // Outline: the two end pixels of every row (a solid bar on the tips).
    const edge = Math.max(1, Math.round(s));
    if (half === 0 || Math.abs(dy) === r) ctx.fillRect(x0, y, x1 - x0, h);
    else {
      ctx.fillRect(x0, y, edge, h);
      ctx.fillRect(x1 - edge, y, edge, h);
    }
  }
}

/** The dither of out-of-range frames: one lit pixel in every 4x4 block (`--d12`), laid on the content so it scrolls with it. */
function dither(ctx: DrawCtx, s: number, x0: number, y0: number, x1: number, y1: number, originX: number, originY: number): void {
  if (x1 <= x0 || y1 <= y0) return;
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = INK;
  const step = Math.max(1, Math.round(4 * s));
  const dot = Math.max(1, Math.round(s));
  const startX = x0 + ((((originX - x0) % step) + step) % step);
  const startY = y0 + ((((originY - y0) % step) + step) % step);
  for (let y = startY; y < y1; y += step) for (let x = startX; x < x1; x += step) ctx.fillRect(x, y, dot, dot);
  ctx.globalAlpha = 1;
}

/**
 * Paints the key area: frame lines, row seams, hold spans, the out-of-range dither, and the keys. Only the visible rows and frames
 * are touched.
 *
 * @example
 * paintGrid(canvas.getContext("2d")!, dpr, view, model);
 */
export function paintGrid(ctx: DrawCtx, dpr: number, view: GridView, m: GridModel): void {
  const s = dpr;
  const tl = m.timeline;
  const W = Math.round(view.width * s);
  const H = Math.round(view.height * s);
  const line = Math.max(1, Math.round(s));
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, W, H);
  const v = visibleCells(view, tl.frames, tl.tracks.length);
  const endX = Math.round(xOfFrame(view, tl.frames) * s);

  // Frame lines: every frame faintly, every beat more strongly.
  ctx.fillStyle = INK;
  for (let f = v.frame0; f <= Math.min(v.frame1, tl.frames); f++) {
    const x = Math.round(xOfFrame(view, f) * s);
    ctx.globalAlpha = f % BEAT === 0 ? 0.3 : 0.12;
    ctx.fillRect(x, 0, line, H);
  }
  // Row seams.
  ctx.globalAlpha = 0.35;
  for (let t = v.track0; t <= v.track1; t++) ctx.fillRect(0, Math.round((yOfTrack(view, t) + ROW_H) * s) - line, Math.min(W, Math.max(0, endX)), line);
  ctx.globalAlpha = 1;

  // Out of range: dither from the end of the timeline to the right edge, over the whole height.
  dither(ctx, s, Math.max(0, endX), 0, W, H, Math.round(-view.scrollX * s), Math.round(-view.scrollY * s));

  for (let t = v.track0; t <= v.track1; t++) {
    const track = tl.tracks[t]!;
    const color = trackColor(track.prop);
    ctx.fillStyle = color;
    const cy = yOfTrack(view, t) + ROW_H / 2;
    // Hold spans: a line from each key to the next one (or to the end of the timeline), only where it is visible.
    const first = Math.max(0, indexAtOrBefore(track.keys, v.frame0));
    for (let i = first; i < track.keys.length; i++) {
      const k = track.keys[i]!;
      if (k.frame > v.frame1) break;
      const next = i + 1 < track.keys.length ? track.keys[i + 1]!.frame : tl.frames;
      const xa = Math.round((xOfFrame(view, k.frame) + CELL_W / 2) * s);
      const xb = Math.round((xOfFrame(view, next) + (i + 1 < track.keys.length ? CELL_W / 2 : 0)) * s);
      if (xb <= xa) continue;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(xa, Math.round(cy * s), xb - xa, line);
    }
    ctx.globalAlpha = 1;
    // Keys.
    for (let i = first; i < track.keys.length; i++) {
      const k = track.keys[i]!;
      if (k.frame > v.frame1) break;
      if (k.frame < v.frame0) continue;
      const cx = xOfFrame(view, k.frame) + CELL_W / 2;
      const on = m.selected.has(keyId(t, k.frame));
      ctx.fillStyle = on ? INK : color;
      diamond(ctx, s, cx, cy, false);
      if (on) {
        // A selected key has a black core: inverted, not colored.
        ctx.fillStyle = PAPER;
        diamond(ctx, s, cx, cy, false, 2);
      }
    }
  }
  // The drag preview: hollow diamonds where the keys would land.
  if (m.drag !== null && m.drag.delta !== 0) {
    ctx.fillStyle = INK;
    for (const r of m.drag.refs) {
      const t = r.track;
      if (t < v.track0 || t > v.track1) continue;
      const f = r.frame + m.drag.delta;
      if (f < 0 || f >= tl.frames) continue;
      diamond(ctx, s, xOfFrame(view, f) + CELL_W / 2, yOfTrack(view, t) + ROW_H / 2, true);
    }
  }
  ctx.globalAlpha = 1;
}

/** The ruler's size: the viewport width by {@link RULER_H}. */
export interface RulerModel {
  frames: number;
  loop: boolean;
}

/**
 * Paints the frame ruler: a tick per frame, a number every beat, the end of the timeline, and the dither beyond it.
 *
 * @example
 * paintRuler(canvas.getContext("2d")!, dpr, view, { frames: 16, loop: true });
 */
export function paintRuler(ctx: DrawCtx, dpr: number, view: GridView, m: RulerModel): void {
  const s = dpr;
  const W = Math.round(view.width * s);
  const H = Math.round(RULER_H * s);
  const line = Math.max(1, Math.round(s));
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, W, H);
  const v = visibleCells({ ...view, height: RULER_H }, m.frames, 1);
  ctx.fillStyle = INK;
  const endX = Math.round(xOfFrame(view, m.frames) * s);
  for (let f = v.frame0; f <= Math.min(v.frame1, m.frames); f++) {
    const x = Math.round(xOfFrame(view, f) * s);
    const beat = f % BEAT === 0;
    const h = Math.round((beat ? 10 : 5) * s);
    ctx.globalAlpha = beat ? 1 : 0.6;
    ctx.fillRect(x, H - line - h, line, h);
    if (beat && f < m.frames && ctx.fillText !== undefined) {
      ctx.globalAlpha = 1;
      ctx.font = `${Math.round(15 * s)}px VT323, monospace`;
      ctx.textBaseline = "top";
      ctx.fillText(String(f), x + Math.round(3 * s), Math.round(2 * s));
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillRect(0, H - line, W, line);
  dither(ctx, s, Math.max(0, endX), 0, W, H, Math.round(-view.scrollX * s), 0);
  // The end marker: a solid bar, doubled for a timeline that loops.
  if (endX >= 0 && endX < W) {
    ctx.globalAlpha = 1;
    ctx.fillRect(endX, 0, line * (m.loop ? 2 : 1), H);
  }
}
