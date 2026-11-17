/**
 * The paint tools as gestures (the tool names are in `tools.ts`, which the toolbar loads). A gesture is one press-drag-release (or one Space press with arrow keys): `down`, any number of
 * `move`s, `up`. It writes into a {@link Stroke} and never touches the document; the controller commits the stroke as one command.
 *
 * Everything works in the sprite's own pixels. The caller supplies a {@link Mapper} that turns an artboard pixel into a sprite
 * pixel: the identity in the source editor, the nine-slice, progress and sprite mappings of `@griddle/render` on the stage.
 */
import { floodFill } from "./fill";
import type { PaintTool } from "./tools";
import type { Pt } from "./pixels";
import { line, plotMirrored, rect } from "./shapes";
import type { Stroke } from "./stroke";

/**
 * Turns an artboard (or source editor) pixel into a sprite pixel. With `clamp` a point outside the surface maps to the nearest
 * pixel inside it (shape tools keep following a pointer that left the sprite); without it, `null` means there is nothing to paint there.
 */
export type Mapper = (x: number, y: number, clamp: boolean) => Pt | null;

/** What a gesture needs to know. */
export interface GestureConfig {
  tool: PaintTool;
  /** Right-click: paint transparent with whatever tool is active. */
  erase: boolean;
  /** The paint color: a palette char code. */
  color: number;
  /** The char code of the palette's transparent char, or `null` when it has none. */
  transparent: number | null;
  mirrorX: boolean;
  mirrorY: boolean;
  /** The rectangle tool fills the box instead of outlining it. */
  rectFilled: boolean;
  /** Shift was held at the press: draw a line from `last`. */
  shift: boolean;
  /** The last pixel a pencil or eraser stroke ended on in this sprite, or `null`. */
  last: Pt | null;
  /** Called with the char code the picker found. */
  onPick?: (code: number) => void;
}

/**
 * One gesture of a pencil, eraser, fill, picker, line or rectangle tool.
 *
 * @example
 * const g = new Gesture(stroke, identity, { tool: "pencil", erase: false, color: 107, transparent: 46, mirrorX: false, mirrorY: false, rectFilled: false, shift: false, last: null });
 * g.down({ x: 3, y: 4 });
 * g.move({ x: 8, y: 4 });
 * g.up();
 */
export class Gesture {
  /** Why nothing is painted (erasing in a palette without a transparent char), or `null`. */
  readonly blocked: string | null;
  private readonly code: number;
  private readonly plot: (x: number, y: number) => void;
  private readonly put: (x: number, y: number) => void;
  private anchor: Pt | null = null;
  private prev: Pt | null = null;
  private lastPixel: Pt | null;
  private active = false;

  constructor(
    private readonly stroke: Stroke,
    private readonly map: Mapper,
    private readonly cfg: GestureConfig,
  ) {
    const erasing = cfg.erase || cfg.tool === "eraser";
    const code = erasing ? cfg.transparent : cfg.color;
    this.blocked = code === null && cfg.tool !== "picker" ? "this palette has no transparent character to erase with" : null;
    this.code = code ?? cfg.color;
    this.lastPixel = cfg.last;
    this.plot = (x, y) => void stroke.set(x, y, this.code);
    this.put = (x, y) => plotMirrored(stroke.w, stroke.h, cfg.mirrorX, cfg.mirrorY, x, y, this.plot);
  }

  /** The sprite pixel the gesture ended on, for Shift+click to start a line from. */
  get last(): Pt | null {
    return this.lastPixel;
  }

  /** True between `down` and `up`. */
  get running(): boolean {
    return this.active;
  }

  /** Starts the gesture at an artboard pixel. Returns false when there is nothing to paint under it. */
  down(p: Pt): boolean {
    if (this.blocked !== null) return false;
    const tool = this.cfg.tool;
    const here = this.map(p.x, p.y, tool === "line" || tool === "rect" || this.cfg.shift);
    if (here === null) return false;
    this.active = true;
    switch (tool) {
      case "picker":
        this.pick(here);
        break;
      case "fill":
        this.fill(here);
        break;
      case "line":
      case "rect":
        this.anchor = here;
        this.shape(here);
        break;
      default:
        // pencil and eraser. Shift+click joins the last pixel to this one.
        if (this.cfg.shift && this.cfg.last !== null) line(this.cfg.last.x, this.cfg.last.y, here.x, here.y, this.put);
        else this.put(here.x, here.y);
        this.lastPixel = here;
        this.prev = p;
        break;
    }
    return true;
  }

  /** Continues the gesture at the next sample. Samples are artboard pixels; the pointer's coalesced events all come through here. */
  move(p: Pt): void {
    if (!this.active) return;
    const tool = this.cfg.tool;
    if (tool === "line" || tool === "rect") {
      const here = this.map(p.x, p.y, true);
      if (here === null) return;
      this.stroke.reset();
      this.shape(here);
      return;
    }
    if (tool === "picker") {
      const here = this.map(p.x, p.y, false);
      if (here !== null) this.pick(here);
      return;
    }
    if (tool === "fill") return;
    // Pencil and eraser: every artboard pixel between the samples, so a fast drag leaves no gaps.
    const from = this.prev;
    this.prev = p;
    if (from === null) this.drawArt(p.x, p.y);
    else line(from.x, from.y, p.x, p.y, this.drawArt);
  }

  /** Paints the sprite pixel under one artboard pixel of a pencil or eraser drag. */
  private readonly drawArt = (x: number, y: number): void => {
    const s = this.map(x, y, false);
    if (s === null) return;
    this.put(s.x, s.y);
    this.lastPixel = s;
  };

  /** Ends the gesture. */
  up(): void {
    this.active = false;
  }

  private shape(to: Pt): void {
    const a = this.anchor;
    if (a === null) return;
    if (this.cfg.tool === "line") line(a.x, a.y, to.x, to.y, this.put);
    else rect(a.x, a.y, to.x, to.y, this.cfg.rectFilled, this.put);
    this.lastPixel = to;
  }

  private pick(at: Pt): void {
    const code = this.stroke.get(at.x, at.y);
    if (code >= 0) this.cfg.onPick?.(code);
  }

  private fill(at: Pt): void {
    const stroke = this.stroke;
    const grid = stroke.grid;
    const span = (x0: number, x1: number, y: number, was: number): void => stroke.noteSpan(x0, x1, y, was);
    // With a mirror the other side is filled from the reflected start, unless it is the same region (already filled, now `code`).
    const seed = (x: number, y: number): void => void floodFill(grid.data, grid.w, grid.h, x, y, this.code, span);
    plotMirrored(grid.w, grid.h, this.cfg.mirrorX, this.cfg.mirrorY, at.x, at.y, seed);
    this.lastPixel = at;
  }
}

export { PAINT_TOOLS, TOOL_LABELS, type PaintTool } from "./tools";
