/**
 * The stage overlay: selection outlines with marching ants, resize handles, the pixel grid, and the collider shapes. It is
 * drawn on a canvas of its own, over the runtime's canvas, with `fillRect` only, at whole device pixels, so lines are crisp
 * at every integer zoom (`pixel-rendering.md`). Chrome stays black and white.
 */
import { applyDefaults, type FileNode, type SchemaRegistry } from "@griddle/lang";
import { findOwner, rootsOf, walk } from "../model/tree";
import { HANDLES, handlePoint, type Rect } from "./tools";
import { GRID_MIN_ZOOM, type View } from "./viewport";

/** The drawing calls the painter uses; a `CanvasRenderingContext2D` satisfies it. */
export interface Ctx2D {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
}

/** A collider as the overlay draws it: its bounding box in artboard pixels. */
export interface ColliderShape {
  shape: "box" | "circle" | "capsule";
  x: number;
  y: number;
  w: number;
  h: number;
  /** Sensors are drawn dashed, bodies solid. */
  sensor: boolean;
}

/**
 * The collider shapes of an owner's nodes, from the document (so they show while the scene is paused and without the physics
 * engine): each collider's box sits at its node's rectangle origin plus the collider's offset.
 *
 * @example
 * const shapes = colliderShapes(file, "Hud", registry, (id) => rects.get(id) ?? null);
 */
export function colliderShapes(file: FileNode, owner: string, registry: SchemaRegistry, rectOf: (id: string) => Rect | null): ColliderShape[] {
  const o = findOwner(file, owner);
  if (o === null) return [];
  const out: ColliderShape[] = [];
  walk(rootsOf(o), (n) => {
    const r = rectOf(n.id);
    if (r === null) return;
    for (const c of n.components) {
      if (c.disabled) continue;
      const kind = c.type === "BoxCollider" ? "box" : c.type === "CircleCollider" ? "circle" : c.type === "CapsuleCollider" ? "capsule" : null;
      const schema = registry.get(c.type);
      if (kind === null || schema === undefined) continue;
      const v = applyDefaults(schema, c.fields);
      const num = (k: string): number => {
        const x = v[k];
        return x !== undefined && x.t === "num" ? x.v : 0;
      };
      const sensor = v.sensor !== undefined && v.sensor.t === "bool" && v.sensor.v;
      const w = kind === "circle" ? num("radius") * 2 : num("width");
      const h = kind === "circle" ? num("radius") * 2 : num("height");
      out.push({ shape: kind, x: r.x + num("offsetX"), y: r.y + num("offsetY"), w, h, sensor });
    }
  });
  return out;
}

/**
 * An onion skin: what a node looks like at another frame of the timeline, as a 1-bit silhouette. `mask` has one byte per pixel of
 * `rect` (1 = opaque) for a sprite; `null` means the whole rectangle.
 */
export interface OnionGhost {
  /** Where the node is drawn at that frame, in artboard pixels. */
  rect: Rect;
  mask: Uint8Array | null;
  /** The frame minus the playhead: negative for previous frames, positive for next ones. */
  offset: number;
}

/** Everything the painter draws. */
export interface OverlayModel {
  view: View;
  /** Artboard size in artboard pixels. */
  w: number;
  h: number;
  /** Rectangles of the selected nodes. */
  selection: readonly Rect[];
  /** The rectangle that gets resize handles, or `null`. */
  handlesFor: Rect | null;
  /** The node under the pointer. */
  hover: Rect | null;
  grid: boolean;
  colliders: readonly ColliderShape[];
  /** Marching ants offset in device pixels. Always 0 when the user asked for reduced motion. */
  phase: number;
  /** The pixel under the pointer or the keyboard cursor while a paint tool is active. */
  pixel?: Rect | null;
  /** The pixel selection, in artboard pixels (sprites only). */
  marquee?: Rect | null;
  /** Onion skins of the selected node at neighbouring frames of the timeline (Animate mode). */
  onion?: readonly OnionGhost[];
}

const DASH = 4;

/** Draws a horizontal or vertical dashed line of 1 or 2 device pixels with fillRect (two passes: black gaps, white dashes). */
function dashed(ctx: Ctx2D, x: number, y: number, len: number, horizontal: boolean, thick: number, phase: number): void {
  if (len <= 0) return;
  ctx.fillStyle = "#000";
  if (horizontal) ctx.fillRect(x, y, len, thick);
  else ctx.fillRect(x, y, thick, len);
  ctx.fillStyle = "#fff";
  const period = DASH * 2;
  const start = -(((phase % period) + period) % period);
  for (let p = start; p < len; p += period) {
    const a = Math.max(0, p);
    const b = Math.min(len, p + DASH);
    if (b <= a) continue;
    if (horizontal) ctx.fillRect(x + a, y, b - a, thick);
    else ctx.fillRect(x, y + a, thick, b - a);
  }
}

function solid(ctx: Ctx2D, x0: number, y0: number, x1: number, y1: number, color: string): void {
  ctx.fillStyle = color;
  const w = x1 - x0;
  const h = y1 - y0;
  ctx.fillRect(x0, y0, w, 1);
  ctx.fillRect(x0, y1 - 1, w, 1);
  ctx.fillRect(x0, y0 + 1, 1, h - 2);
  ctx.fillRect(x1 - 1, y0 + 1, 1, h - 2);
}

function dashedBox(ctx: Ctx2D, x0: number, y0: number, x1: number, y1: number, phase: number): void {
  dashed(ctx, x0, y0, x1 - x0, true, 1, phase);
  dashed(ctx, x0, y1 - 1, x1 - x0, true, 1, phase);
  dashed(ctx, x0, y0 + 1, y1 - y0 - 2, false, 1, phase);
  dashed(ctx, x1 - 1, y0 + 1, y1 - y0 - 2, false, 1, phase);
}

/** The device rectangle `[x0, y0, x1, y1)` of an artboard rectangle, with at least a 2 px extent so a thin node stays visible. */
function deviceRect(view: View, r: Rect): [number, number, number, number] {
  const x0 = r.x * view.zoom;
  const y0 = r.y * view.zoom;
  return [x0, y0, Math.max(x0 + 2, (r.x + r.w) * view.zoom), Math.max(y0 + 2, (r.y + r.h) * view.zoom)];
}

/**
 * Draws one onion skin as a Bayer 50% dither of whole artboard pixels in white: previous frames on the even squares of the
 * checkerboard, next frames on the odd ones, so the two read apart without color.
 */
function paintGhost(ctx: Ctx2D, view: View, g: OnionGhost): void {
  const { rect, mask } = g;
  const parity = g.offset < 0 ? 0 : 1;
  const z = view.zoom;
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const ax = rect.x + x;
      const ay = rect.y + y;
      if (((ax + ay) & 1) !== parity) continue;
      if (mask !== null && mask[y * rect.w + x] === 0) continue;
      ctx.fillRect(ax * z, ay * z, z, z);
    }
  }
}

/**
 * Clears the overlay canvas and draws the model. Every coordinate is an integer.
 *
 * @example
 * paintOverlay(canvas.getContext("2d")!, model);
 */
export function paintOverlay(ctx: Ctx2D, m: OverlayModel): void {
  const W = m.w * m.view.zoom;
  const H = m.h * m.view.zoom;
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, W, H);

  if (m.grid && m.view.zoom >= GRID_MIN_ZOOM) {
    ctx.fillStyle = "#fff";
    ctx.globalAlpha = 0.18;
    for (let x = 1; x < m.w; x++) ctx.fillRect(x * m.view.zoom, 0, 1, H);
    for (let y = 1; y < m.h; y++) ctx.fillRect(0, y * m.view.zoom, W, 1);
    ctx.globalAlpha = 1;
  }

  if (m.onion !== undefined && m.onion.length > 0) {
    ctx.fillStyle = "#fff";
    for (const g of m.onion) paintGhost(ctx, m.view, g);
  }

  for (const c of m.colliders) {
    if (c.w <= 0 || c.h <= 0) continue;
    const [x0, y0, x1, y1] = deviceRect(m.view, c);
    if (c.sensor) dashedBox(ctx, x0, y0, x1, y1, 0);
    else {
      solid(ctx, x0 - 1, y0 - 1, x1 + 1, y1 + 1, "#000");
      solid(ctx, x0, y0, x1, y1, "#fff");
    }
  }

  if (m.hover !== null) {
    const [x0, y0, x1, y1] = deviceRect(m.view, m.hover);
    ctx.globalAlpha = 0.6;
    solid(ctx, x0, y0, x1, y1, "#fff");
    ctx.globalAlpha = 1;
  }

  for (const r of m.selection) {
    const [x0, y0, x1, y1] = deviceRect(m.view, r);
    dashedBox(ctx, x0, y0, x1, y1, m.phase);
  }

  if (m.marquee != null) {
    const [x0, y0, x1, y1] = deviceRect(m.view, m.marquee);
    solid(ctx, x0 - 1, y0 - 1, x1 + 1, y1 + 1, "#000");
    dashedBox(ctx, x0, y0, x1, y1, m.phase);
  }

  if (m.pixel != null) {
    // A black ring around a white one, so the cursor shows on light and dark art alike, and never a fill (the art stays visible).
    const [x0, y0, x1, y1] = deviceRect(m.view, m.pixel);
    solid(ctx, x0 - 1, y0 - 1, x1 + 1, y1 + 1, "#000");
    solid(ctx, x0, y0, x1, y1, "#fff");
  }

  if (m.handlesFor !== null) {
    const size = 7;
    const half = size >> 1;
    for (const h of HANDLES) {
      const p = handlePoint(m.handlesFor, h);
      const cx = Math.round(p.x * m.view.zoom);
      const cy = Math.round(p.y * m.view.zoom);
      ctx.fillStyle = "#000";
      ctx.fillRect(cx - half - 1, cy - half - 1, size + 2, size + 2);
      ctx.fillStyle = "#fff";
      ctx.fillRect(cx - half, cy - half, size, size);
    }
  }
}
