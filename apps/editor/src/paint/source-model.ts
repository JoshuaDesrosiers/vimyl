/**
 * The source editor's logic as pure functions: how big a cell is, where the nine-slice guides sit, how a guide moves, and the
 * operation that stores a margin. The component (`SourceEditor.tsx`) only wires these to the DOM.
 */
import type { FileNode, NineSliceNode } from "@griddle/lang";
import { ZERO_SPAN } from "@griddle/lang";
import type { NineSliceRule } from "@griddle/render";
import type { Op } from "../model/ops";
import type { PaintColor, PaintPalette, PixelGrid, PixelRect, Pt } from "./pixels";

/** The four margins of a nine-slice, named as in the `.grd` file. */
export type Side = "top" | "right" | "bottom" | "left";

/** The sides in reading order. */
export const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];

/** The name of a side for labels. */
export const SIDE_LABELS: Readonly<Record<Side, string>> = { top: "Top margin", right: "Right margin", bottom: "Bottom margin", left: "Left margin" };

/** The size of the source editor's canvas. Cells are whole device pixels, so every texel is drawn the same size at any DPR. */
export interface SourceLayout {
  /** Device pixels per sprite pixel. */
  cell: number;
  /** Canvas backing store size in device pixels. */
  width: number;
  height: number;
  /** CSS size: backing store divided by the device pixel ratio. */
  cssW: number;
  cssH: number;
}

/**
 * The layout that shows a `w` x `h` sprite as large as `maxCss` CSS pixels allow, in whole device pixels per sprite pixel (at least 3, so
 * the grid is visible).
 *
 * @example
 * sourceLayout(12, 12, 1); // { cell: 16, width: 192, height: 192, cssW: 192, cssH: 192 }
 */
export function sourceLayout(w: number, h: number, dpr: number, maxCss = 192): SourceLayout {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const cell = Math.max(3, Math.floor((maxCss * d) / Math.max(1, w, h)));
  return { cell, width: w * cell, height: h * cell, cssW: (w * cell) / d, cssH: (h * cell) / d };
}

/** The sprite pixel under a point of the canvas (CSS pixels from its top-left corner). It may lie outside the sprite: a drag that left it. */
export function rawCellAt(layout: SourceLayout, dpr: number, cssX: number, cssY: number): Pt {
  return { x: Math.floor((cssX * dpr) / layout.cell), y: Math.floor((cssY * dpr) / layout.cell) };
}

/** The sprite pixel under a point of the canvas (CSS pixels from its top-left corner), or `null` outside the sprite. */
export function cellAt(layout: SourceLayout, dpr: number, w: number, h: number, cssX: number, cssY: number): Pt | null {
  const p = rawCellAt(layout, dpr, cssX, cssY);
  return p.x < 0 || p.y < 0 || p.x >= w || p.y >= h ? null : p;
}

/** The margin of a side. */
export function marginOf(rule: NineSliceRule, side: Side): number {
  return rule[side];
}

/**
 * The largest margin a side may have: the opposite margins together leave at least one pixel of middle, so the center can stretch.
 * (The mockup's rule: left + right < width, top + bottom < height.)
 */
export function maxMargin(rule: NineSliceRule, side: Side, w: number, h: number): number {
  switch (side) {
    case "left":
      return Math.max(0, w - 1 - rule.right);
    case "right":
      return Math.max(0, w - 1 - rule.left);
    case "top":
      return Math.max(0, h - 1 - rule.bottom);
    case "bottom":
      return Math.max(0, h - 1 - rule.top);
  }
}

/**
 * The rule with one margin set, clamped to `0..maxMargin`. Returns the same object when nothing changes.
 *
 * @example
 * withMargin({ top: 2, right: 2, bottom: 2, left: 2, tile: false }, "left", 9, 8, 8); // left becomes 5 (width 8 - 1 - right 2)
 */
export function withMargin(rule: NineSliceRule, side: Side, value: number, w: number, h: number): NineSliceRule {
  const v = Math.min(maxMargin(rule, side, w, h), Math.max(0, Math.round(Number.isFinite(value) ? value : 0)));
  return v === rule[side] ? rule : { ...rule, [side]: v };
}

/** The grid line a guide sits on: the boundary between pixels (`0..w` across, `0..h` down). */
export function guideLine(rule: NineSliceRule, side: Side, w: number, h: number): number {
  switch (side) {
    case "top":
      return rule.top;
    case "left":
      return rule.left;
    case "bottom":
      return h - rule.bottom;
    case "right":
      return w - rule.right;
  }
}

/** The margin that puts a guide on grid line `line`. The inverse of {@link guideLine}. */
export function marginAtLine(side: Side, line: number, w: number, h: number): number {
  switch (side) {
    case "top":
    case "left":
      return line;
    case "bottom":
      return h - line;
    case "right":
      return w - line;
  }
}

/** The grid line nearest to a point of the canvas along the guide's axis (CSS pixels from the canvas corner). */
export function nearestLine(layout: SourceLayout, dpr: number, side: Side, cssX: number, cssY: number): number {
  const along = side === "top" || side === "bottom" ? cssY : cssX;
  return Math.round((along * dpr) / layout.cell);
}

/** How much one arrow key press moves a margin when it is pressed on `side` (the margin grows when the guide moves toward the middle). */
export function arrowDelta(side: Side, key: string): number {
  const toward: Record<Side, string> = { top: "ArrowDown", left: "ArrowRight", bottom: "ArrowUp", right: "ArrowLeft" };
  const away: Record<Side, string> = { top: "ArrowUp", left: "ArrowLeft", bottom: "ArrowDown", right: "ArrowRight" };
  return key === toward[side] ? 1 : key === away[side] ? -1 : 0;
}

/** The nine-slice rule the document gives `sprite`, or `null` when it has none. */
export function ruleOf(file: FileNode, sprite: string): NineSliceRule | null {
  for (const d of file.decls) if (d.kind === "nineslice" && d.sprite === sprite) return { top: d.top, right: d.right, bottom: d.bottom, left: d.left, tile: d.fill === "tile" };
  return null;
}

/**
 * The operation that stores `rule` as the nine-slice rule of `sprite`: it replaces the existing `nineslice` declaration (keeping its
 * comments and fill mode), or inserts one after the sprite. `null` when nothing would change or the sprite is not in the file.
 *
 * @example
 * const op = sliceOp(file, "panel", { top: 3, right: 2, bottom: 2, left: 2, tile: false });
 */
export function sliceOp(file: FileNode, sprite: string, rule: NineSliceRule): Op | null {
  const at = file.decls.findIndex((d) => d.kind === "nineslice" && d.sprite === sprite);
  const fill: NineSliceNode["fill"] = rule.tile ? "tile" : "stretch";
  if (at >= 0) {
    const d = file.decls[at] as NineSliceNode;
    if (d.top === rule.top && d.right === rule.right && d.bottom === rule.bottom && d.left === rule.left && (d.fill ?? "stretch") === fill) return null;
    return { t: "replaceDecl", index: at, decl: { ...d, top: rule.top, right: rule.right, bottom: rule.bottom, left: rule.left, fill: d.fill === null && !rule.tile ? null : fill } };
  }
  const spriteAt = file.decls.findIndex((d) => d.kind === "sprite" && d.name === sprite);
  if (spriteAt < 0) return null;
  const decl: NineSliceNode = { kind: "nineslice", sprite, top: rule.top, right: rule.right, bottom: rule.bottom, left: rule.left, fill, span: ZERO_SPAN, comments: [], trailingComments: [] };
  // After the sprite, and after the other nine-slice rules that follow it, so the rules stay together.
  let index = spriteAt + 1;
  while (file.decls[index]?.kind === "nineslice") index++;
  return { t: "insertDecl", index, decl };
}

/** A starting rule for a sprite that has none: one pixel on every side where the sprite is big enough. */
export function defaultRule(w: number, h: number): NineSliceRule {
  const x = w >= 3 ? 1 : 0;
  const y = h >= 3 ? 1 : 0;
  return { top: y, right: x, bottom: y, left: x, tile: false };
}

/** `f1`, `f2`...: the chips for the frames of a sprite. Empty for a sprite with one frame. */
export function frameChips(frameCount: number): string[] {
  return frameCount <= 1 ? [] : Array.from({ length: frameCount }, (_, i) => `f${i + 1}`);
}

// ------------------------------------------------------------------ drawing

/** The drawing calls the source painter uses; a `CanvasRenderingContext2D` satisfies it. */
export interface SourceCtx {
  fillStyle: string | CanvasGradient | CanvasPattern;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
}

/** What the painter draws. */
export interface SourceView {
  grid: PixelGrid;
  palette: PaintPalette | null;
  layout: SourceLayout;
  selection: PixelRect | null;
  cursor: Pt | null;
  /** Marching ants offset in device pixels (0 for reduced motion). */
  phase: number;
}

const CLEAR_A = "#fff";
// A light checkerboard for transparent pixels (the light theme), like a modern image editor.
const CLEAR_B = "#e5e7eb";

function colorOf(palette: PaintPalette | null, code: number): PaintColor | null {
  if (palette === null) return null;
  const ch = String.fromCharCode(code);
  return palette.colors.find((c) => c.char === ch) ?? null;
}

/**
 * Draws the sprite at integer cells: each pixel in its palette color, transparent ones as a 2 x 2 dither (as the design's stage
 * background), a faint grid when cells are big enough, the selection and the pixel cursor. Only `fillRect` is used, at whole device
 * pixels, so nothing is smoothed.
 *
 * @example
 * paintSource(canvas.getContext("2d")!, { grid, palette, layout, selection: null, cursor: null, phase: 0 });
 */
export function paintSource(ctx: SourceCtx, v: SourceView): void {
  const { grid, layout } = v;
  const c = layout.cell;
  ctx.clearRect(0, 0, layout.width, layout.height);
  const half = Math.max(1, c >> 1);
  // Pixels are grouped in rows of equal color so a long run is one fillRect.
  for (let y = 0; y < grid.h; y++) {
    let x = 0;
    while (x < grid.w) {
      const code = grid.data[y * grid.w + x]!;
      let end = x + 1;
      while (end < grid.w && grid.data[y * grid.w + end] === code) end++;
      const color = colorOf(v.palette, code)?.color ?? null;
      if (color !== null) {
        ctx.fillStyle = color;
        ctx.fillRect(x * c, y * c, (end - x) * c, c);
      } else {
        for (let k = x; k < end; k++) {
          ctx.fillStyle = CLEAR_A;
          ctx.fillRect(k * c, y * c, half, half);
          ctx.fillRect(k * c + half, y * c + half, c - half, c - half);
          ctx.fillStyle = CLEAR_B;
          ctx.fillRect(k * c + half, y * c, c - half, half);
          ctx.fillRect(k * c, y * c + half, half, c - half);
        }
      }
      x = end;
    }
  }
  if (c >= 6) {
    ctx.fillStyle = "rgba(0,0,0,.35)";
    for (let i = 1; i < grid.w; i++) ctx.fillRect(i * c, 0, 1, layout.height);
    for (let i = 1; i < grid.h; i++) ctx.fillRect(0, i * c, layout.width, 1);
  }
  if (v.selection !== null) ring(ctx, v.selection.x * c, v.selection.y * c, v.selection.w * c, v.selection.h * c, v.phase);
  if (v.cursor !== null && v.cursor.x >= 0 && v.cursor.y >= 0 && v.cursor.x < grid.w && v.cursor.y < grid.h) {
    const x = v.cursor.x * c;
    const y = v.cursor.y * c;
    box(ctx, x - 1, y - 1, c + 2, c + 2, "#000");
    box(ctx, x, y, c, c, "#fff");
  }
}

function box(ctx: SourceCtx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y + 1, 1, h - 2);
  ctx.fillRect(x + w - 1, y + 1, 1, h - 2);
}

/** A dashed rectangle: black gaps under white dashes, so it shows on any color. */
function ring(ctx: SourceCtx, x: number, y: number, w: number, h: number, phase: number): void {
  box(ctx, x, y, w, h, "#000");
  ctx.fillStyle = "#fff";
  const dash = 4;
  const period = dash * 2;
  const start = -(((phase % period) + period) % period);
  for (let p = start; p < w; p += period) {
    const a = Math.max(0, p);
    const b = Math.min(w, p + dash);
    if (b > a) {
      ctx.fillRect(x + a, y, b - a, 1);
      ctx.fillRect(x + a, y + h - 1, b - a, 1);
    }
  }
  for (let p = start; p < h; p += period) {
    const a = Math.max(0, p);
    const b = Math.min(h, p + dash);
    if (b > a) {
      ctx.fillRect(x, y + a, 1, b - a);
      ctx.fillRect(x + w - 1, y + a, 1, b - a);
    }
  }
}
