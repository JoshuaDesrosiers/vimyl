/**
 * The select tool as pure functions: hit-testing, resize handles, and the operations a move or resize makes.
 * Everything is in whole artboard pixels.
 */
import type { SceneNode } from "@griddle/lang";
import type { Op } from "../model/ops";

/** A rectangle in artboard pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A node's rectangle with its id, in drawing order (later is on top). */
export interface Box extends Rect {
  id: string;
}

/** True when the pixel `(x, y)` is inside the rectangle. */
export function contains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

/**
 * The topmost box under the pixel `(x, y)`: boxes are in drawing order, so the last one that contains the pixel wins.
 * Boxes without an area (cameras, empty groups) never match.
 *
 * @example
 * topmostAt([{ id: "floor", x: 0, y: 54, w: 96, h: 10 }, { id: "ghost", x: 10, y: 42, w: 12, h: 12 }], 12, 50); // "ghost"
 */
export function topmostAt(boxes: readonly Box[], x: number, y: number): string | null {
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i]!;
    if (b.w > 0 && b.h > 0 && contains(b, x, y)) return b.id;
  }
  return null;
}

/** The eight resize handles. */
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const HANDLES: readonly Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** The center of a handle in artboard coordinates. */
export function handlePoint(r: Rect, h: Handle): { x: number; y: number } {
  const x = h.includes("w") ? r.x : h.includes("e") ? r.x + r.w : r.x + r.w / 2;
  const y = h.includes("n") ? r.y : h.includes("s") ? r.y + r.h : r.y + r.h / 2;
  return { x, y };
}

/**
 * The handle under a pointer, if any. `ax, ay` are exact (fractional) artboard coordinates, `zoom` the device pixels per
 * artboard pixel, `grabDevice` the half-size of a handle's grab area in device pixels (so handles stay the same size on
 * screen at every zoom).
 */
export function handleAt(r: Rect, ax: number, ay: number, zoom: number, grabDevice = 5): Handle | null {
  const grab = grabDevice / zoom;
  let best: Handle | null = null;
  let bestD = Infinity;
  for (const h of HANDLES) {
    const p = handlePoint(r, h);
    const d = Math.max(Math.abs(ax - p.x), Math.abs(ay - p.y));
    if (d <= grab && d < bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

/**
 * The rectangle after dragging `handle` by `(dx, dy)` artboard pixels. The opposite edges stay put and the size never goes
 * below `min`.
 *
 * @example
 * resizeRect({ x: 10, y: 10, w: 20, h: 20 }, "se", 5, -30, 1); // { x: 10, y: 10, w: 25, h: 1 }
 */
export function resizeRect(start: Rect, handle: Handle, dx: number, dy: number, min = 1): Rect {
  let { x, y, w, h } = start;
  if (handle.includes("e")) w = Math.max(min, start.w + dx);
  if (handle.includes("s")) h = Math.max(min, start.h + dy);
  if (handle.includes("w")) {
    w = Math.max(min, start.w - dx);
    x = start.x + start.w - w;
  }
  if (handle.includes("n")) {
    h = Math.max(min, start.h - dy);
    y = start.y + start.h - h;
  }
  return { x, y, w, h };
}

/** Whether a node form can be resized with handles: it has a `size`. */
export function resizable(node: SceneNode): boolean {
  return (node.nodeType === "rect" || node.nodeType === "nineslice") && node.props.size?.t === "vec";
}

/** Operations that move nodes by `(dx, dy)`: each node's local `at` changes by the same whole pixels. */
export function moveOps(owner: string, nodes: readonly SceneNode[], dx: number, dy: number): Op[] {
  const ops: Op[] = [];
  for (const n of nodes) {
    const at = n.props.at;
    const base = at !== undefined && at.t === "vec" ? at : { t: "vec" as const, x: 0, y: 0 };
    if (dx === 0 && dy === 0) continue;
    ops.push({ t: "setProp", node: { owner, id: n.id }, key: "at", value: { t: "vec", x: base.x + dx, y: base.y + dy } });
  }
  return ops;
}

/**
 * Operations that resize a node to `rect` (given in the same space as `start`, the node's rectangle before the drag):
 * the local `at` moves by how much the left and top edges moved, and `size` becomes the new width and height.
 */
export function resizeOps(owner: string, node: SceneNode, start: Rect, rect: Rect): Op[] {
  const at = node.props.at;
  const base = at !== undefined && at.t === "vec" ? at : { t: "vec" as const, x: 0, y: 0 };
  const ops: Op[] = [];
  if (rect.x !== start.x || rect.y !== start.y) ops.push({ t: "setProp", node: { owner, id: node.id }, key: "at", value: { t: "vec", x: base.x + rect.x - start.x, y: base.y + rect.y - start.y } });
  if (rect.w !== start.w || rect.h !== start.h) ops.push({ t: "setProp", node: { owner, id: node.id }, key: "size", value: { t: "vec", x: rect.w, y: rect.h } });
  return ops;
}

/** The movement of an arrow key on the stage: one pixel, or eight with Shift. `null` for other keys. */
export function nudge(key: string, shift: boolean): { dx: number; dy: number } | null {
  const n = shift ? 8 : 1;
  switch (key) {
    case "ArrowLeft":
      return { dx: -n, dy: 0 };
    case "ArrowRight":
      return { dx: n, dy: 0 };
    case "ArrowUp":
      return { dx: 0, dy: -n };
    case "ArrowDown":
      return { dx: 0, dy: n };
    default:
      return null;
  }
}

/** The union of rectangles, or `null` for none. */
export function unionRect(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
