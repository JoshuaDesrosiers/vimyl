/**
 * The paint controller: turns pointer samples and key presses into strokes on the document's sprites.
 *
 * One gesture is one {@link Stroke}. While it runs, the controller changes only the live atlas: the dirty rectangle is pushed as
 * one patch per animation frame (`schedule`), and the runtime redraws. When the gesture ends, the stroke's net change is run on
 * the document as one `paintPixels` command, which is one undo step. The document change then reaches the stage like any other
 * (`patchesFor`), which rewrites the same texels, so undo and redo repaint the atlas without rebuilding the scene.
 *
 * The controller does not know where the pointer is painting: a {@link PaintSource} says which sprite frame, and how the
 * surface's pixels map to the sprite's (`@griddle/render`'s `paintTarget` on the stage, the identity in the source editor).
 */
import type { PaintSurface } from "@griddle/render";
import { paintTarget } from "@griddle/render";
import type { Editor } from "../app/editor";
import { announce } from "../theme/announce";
import { Gesture, type GestureConfig, type Mapper } from "./gesture";
import type { PaintTool } from "./tools";
import { paletteFor, spriteNamed, gridOf, type CharIndex, type PaintPalette, type PixelGrid, type PixelRect, type Pt } from "./pixels";
import { SelectGesture, clearPixels, copyPixels, stampPixels } from "./select";
import { Stroke, type AtlasSink } from "./stroke";

/** What the controller needs from the stage (or a test double). */
export interface PaintHost {
  /** The paintable nodes under an artboard pixel, topmost first. */
  hitsAt(ax: number, ay: number): { id: string; surface: PaintSurface }[];
  /** Character to atlas index for a sprite's palette. */
  charIndexOf(sprite: string): CharIndex | null;
  /** Where a stroke on a sprite frame shows up. */
  sinkOf(sprite: string, frame: number): AtlasSink | null;
  /** Draws the scene again (after a patch). */
  redraw(): void;
  /** Selects the node a click painted on. */
  select(id: string): void;
}

/** What one gesture paints on. */
export interface PaintSource {
  sprite: string;
  frame: number;
  /** Artboard (or source editor) pixel to sprite pixel. */
  map: Mapper;
  /** The node the click landed on, to select it; `null` in the source editor. */
  node: string | null;
}

/** Pointer details a gesture starts with. */
export interface Press {
  /** 0 paints, 2 (right button) erases. */
  button: number;
  shift: boolean;
  /** Alt copies when moving selected pixels. */
  alt: boolean;
}

interface Run {
  stroke: Stroke;
  sink: AtlasSink;
  sprite: string;
  frame: number;
  label: string;
  tool: PaintTool;
  gesture: Gesture | null;
  select: SelectGesture | null;
  /** The source the gesture started on (a key gesture goes on painting there). */
  source: PaintSource;
}

/** The `Mapper` of a surface of the stage. Points outside it are `null`, or the nearest pixel inside it when clamped. */
export function surfaceMapper(surface: PaintSurface): Mapper {
  return (x, y, clamp) => {
    let ax = x;
    let ay = y;
    if (clamp) {
      ax = Math.min(surface.x + surface.w - 1, Math.max(surface.x, ax));
      ay = Math.min(surface.y + surface.h - 1, Math.max(surface.y, ay));
    }
    const t = paintTarget(surface, ax, ay);
    return t === null ? null : { x: t.sx, y: t.sy };
  };
}

/** The mapper of the source editor: its cells are sprite pixels. Points outside are clamped or `null`. */
export function identityMapper(w: number, h: number): Mapper {
  return (x, y, clamp) => {
    if (clamp) return { x: Math.min(w - 1, Math.max(0, x)), y: Math.min(h - 1, Math.max(0, y)) };
    return x < 0 || y < 0 || x >= w || y >= h ? null : { x, y };
  };
}

/**
 * The paint controller.
 *
 * @example
 * const paint = new PaintController(editor, stageHost, schedule);
 * const src = paint.sourceAt({ x: 16, y: 48 });
 * if (src !== null && paint.begin(src, { x: 16, y: 48 }, { button: 0, shift: false, alt: false })) {
 *   paint.move([{ x: 20, y: 48 }]);
 *   paint.end(); // one undo step
 * }
 */
export class PaintController {
  private run: Run | null = null;
  private pending = false;

  constructor(
    private readonly editor: Editor,
    private readonly host: PaintHost,
    private readonly schedule: (fn: () => void) => void,
  ) {}

  /** The active paint tool, or `null` when the select tool (or nothing) is active. */
  get tool(): PaintTool | null {
    const t = this.editor.tool.peek();
    return t === "select" ? null : t;
  }

  /** True between `begin` and `end`. */
  get running(): boolean {
    return this.run !== null;
  }

  /** The live pixels of the gesture in progress when it paints `sprite` frame `frame`, else `null` (the document's pixels are current). */
  liveGrid(sprite: string, frame: number): PixelGrid | null {
    const r = this.run;
    return r !== null && r.sprite === sprite && r.frame === frame ? r.stroke.grid : null;
  }

  // ------------------------------------------------------------------ where a click paints

  /** The id of the single selected node of the stage's owner, or `null`. */
  private selectedNode(): string | null {
    const project = this.editor.project.peek();
    const owner = project.activeOwner.peek();
    const items = project.selection.items.peek();
    const only = items.length === 1 ? items[0]! : null;
    return only !== null && only.kind === "node" && only.owner === owner ? only.id : null;
  }

  /**
   * What a press at artboard pixel `art` paints: the selected node when the pixel lies on it, else the topmost paintable node.
   * The frame is the one displayed, or the one chosen with the source editor's chips when it is for the same sprite.
   */
  sourceAt(art: Pt): PaintSource | null {
    const hits = this.host.hitsAt(art.x, art.y);
    if (hits.length === 0) return null;
    const chosen = this.selectedNode();
    const hit = hits.find((h) => h.id === chosen) ?? hits[0]!;
    const surface = hit.surface;
    const here = paintTarget(surface, art.x, art.y);
    if (here === null) return null;
    const choice = this.editor.paint.frameChoice.peek();
    const frame = choice !== null && choice.sprite === surface.sprite && surface.kind !== "progress" && choice.frame < surface.frameCount ? choice.frame : here.frame;
    return { sprite: surface.sprite, frame, map: surfaceMapper(surface), node: hit.id };
  }

  // ------------------------------------------------------------------ gestures

  /** Opens a stroke on a sprite frame. Announces and returns `null` when it cannot be painted. */
  private open(sprite: string, frame: number): { stroke: Stroke; sink: AtlasSink; pal: PaintPalette } | null {
    const doc = this.editor.doc.peek();
    if (doc === null) return null;
    if (doc.readOnly) {
      announce("This file has syntax errors, so it cannot be painted. Fix them in Code mode first");
      return null;
    }
    const file = doc.file.peek();
    const node = spriteNamed(file, sprite);
    const grid = node === null ? null : gridOf(node, frame);
    if (node === null || grid === null) {
      announce(node?.from != null ? `Sprite ${sprite} comes from ${node.from}; import it to paint it` : `Sprite ${sprite} has no pixels to paint`);
      return null;
    }
    const pal = paletteFor(file, node);
    const index = this.host.charIndexOf(sprite);
    const sink = this.host.sinkOf(sprite, frame);
    if (pal === null || index === null || sink === null) {
      announce(`Sprite ${sprite} is not on the stage yet`);
      return null;
    }
    return { stroke: new Stroke(grid, index), sink, pal };
  }

  private colorOf(pal: PaintPalette): number {
    const want = this.editor.paint.color.peek();
    const c = pal.colors.find((x) => x.char === want) ?? pal.colors.find((x) => x.color !== null) ?? pal.colors[0];
    return c === undefined ? 0 : c.char.charCodeAt(0);
  }

  /**
   * Starts a gesture with the active tool at `p`. Returns false when nothing is painted there (the reason is announced).
   * Painting selects the node that was clicked.
   */
  begin(src: PaintSource, p: Pt, press: Press): boolean {
    const tool = this.tool;
    if (tool === null) return false;
    if (this.run !== null) this.cancel();
    const paint = this.editor.paint;
    const o = this.open(src.sprite, src.frame);
    if (o === null) return false;
    const { stroke, sink, pal } = o;
    const transparent = pal.transparent === null ? null : pal.transparent.charCodeAt(0);
    const erase = press.button === 2;
    let gesture: Gesture | null = null;
    let select: SelectGesture | null = null;
    let label: string;
    if (tool === "marquee") {
      const cur = paint.selection.peek();
      const rect = cur !== null && cur.sprite === src.sprite && cur.frame === src.frame ? cur.rect : null;
      select = new SelectGesture(stroke, src.map, rect, transparent, press.alt);
      label = press.alt ? "Copy pixels" : "Move pixels";
      if (!select.down(p)) return false;
    } else {
      const last = paint.last;
      const cfg: GestureConfig = {
        tool,
        erase,
        color: this.colorOf(pal),
        transparent,
        mirrorX: paint.mirrorX.peek(),
        mirrorY: paint.mirrorY.peek(),
        rectFilled: paint.rectFilled.peek(),
        shift: press.shift,
        last: last !== null && last.sprite === src.sprite && last.frame === src.frame ? last.pt : null,
        onPick: (code) => {
          paint.color.value = String.fromCharCode(code);
          announce(`Picked ${describeColor(pal, String.fromCharCode(code))}`);
        },
      };
      gesture = new Gesture(stroke, src.map, cfg);
      if (gesture.blocked !== null) {
        announce(`Cannot ${erase || tool === "eraser" ? "erase" : "paint"}: ${gesture.blocked}`);
        return false;
      }
      label = erase || tool === "eraser" ? "Erase" : tool === "fill" ? "Fill" : tool === "line" ? "Line" : tool === "rect" ? "Rectangle" : "Paint";
      if (!gesture.down(p)) return false;
    }
    if (src.node !== null) this.host.select(src.node);
    this.run = { stroke, sink, sprite: src.sprite, frame: src.frame, label, tool, gesture, select, source: src };
    this.changed();
    return true;
  }

  /** Continues the gesture with pointer samples (a pointer's coalesced events, oldest first). */
  move(points: readonly Pt[]): void {
    const r = this.run;
    if (r === null) return;
    for (const p of points) {
      r.gesture?.move(p);
      r.select?.move(p);
    }
    this.changed();
  }

  /** Ends the gesture: pushes the last pixels to the screen and commits the stroke as one undo command. */
  end(): void {
    const r = this.run;
    if (r === null) return;
    this.run = null;
    let moved = false;
    if (r.gesture !== null) {
      r.gesture.up();
      const last = r.gesture.last;
      if (last !== null && (r.tool === "pencil" || r.tool === "eraser")) this.editor.paint.last = { sprite: r.sprite, frame: r.frame, pt: last };
    }
    if (r.select !== null) {
      const res = r.select.up();
      moved = res.edited;
      this.editor.paint.selection.value = res.rect === null ? null : { sprite: r.sprite, frame: r.frame, rect: res.rect };
    }
    this.flush(r);
    const count = this.commit(r);
    if (r.tool === "fill" && count > 0) announce(`Filled ${count} ${count === 1 ? "pixel" : "pixels"}`);
    else if (moved && count > 0) announce(`${r.label}: ${count} ${count === 1 ? "pixel" : "pixels"}`);
  }

  /** Abandons the gesture and puts the pixels back. */
  cancel(): void {
    const r = this.run;
    if (r === null) return;
    this.run = null;
    r.select?.cancel();
    if (r.select !== null) {
      const cur = r.select.selection;
      this.editor.paint.selection.value = cur === null ? null : { sprite: r.sprite, frame: r.frame, rect: cur };
    }
    r.stroke.reset();
    this.flush(r);
  }

  /** Marks that the gesture changed pixels: one flush is scheduled per frame, however many samples came in. */
  private changed(): void {
    const r = this.run;
    if (r !== null && r.select !== null) {
      const sel = r.select.selection;
      this.editor.paint.selection.value = sel === null ? null : { sprite: r.sprite, frame: r.frame, rect: sel };
    }
    if (this.pending) return;
    this.pending = true;
    this.schedule(() => {
      this.pending = false;
      if (this.run !== null) this.flush(this.run);
    });
  }

  /** Pushes the stroke's dirty rectangle to the atlas and redraws. Returns true when something was pushed. */
  private flush(r: Run): boolean {
    if (!r.stroke.flush(r.sink)) return false;
    this.host.redraw();
    this.editor.paint.live.value = this.editor.paint.live.peek() + 1;
    return true;
  }

  /** Runs the stroke's net change as one command. Returns how many pixels changed. */
  private commit(r: Run, coalesce?: string): number {
    const doc = this.editor.doc.peek();
    const changes = r.stroke.net();
    if (doc === null || changes.length === 0) return 0;
    doc.run(r.label, [{ t: "paintPixels", sprite: r.sprite, frame: r.frame, changes }], coalesce === undefined ? undefined : { coalesce });
    this.editor.paint.live.value = this.editor.paint.live.peek() + 1;
    return changes.length;
  }

  // ------------------------------------------------------------------ pixel selection actions

  /** The sprite frame the pixel selection actions work on: the selection's, else the selected node's asset. */
  private frameRef(): { sprite: string; frame: number } | null {
    const paint = this.editor.paint;
    const sel = paint.selection.peek();
    if (sel !== null) return { sprite: sel.sprite, frame: sel.frame };
    const a = paint.asset.peek();
    if (a === null) return null;
    const choice = paint.frameChoice.peek();
    return { sprite: a.sprite, frame: choice !== null && choice.sprite === a.sprite && a.kind !== "progress" ? choice.frame : a.frame };
  }

  /** Runs `edit` on a stroke over the current frame, shows the result and commits it as one command. */
  private edit(label: string, edit: (stroke: Stroke, pal: PaintPalette) => void, coalesce?: string): number {
    const f = this.frameRef();
    if (f === null) return 0;
    const o = this.open(f.sprite, f.frame);
    if (o === null) return 0;
    edit(o.stroke, o.pal);
    const r: Run = { stroke: o.stroke, sink: o.sink, sprite: f.sprite, frame: f.frame, label, tool: "marquee", gesture: null, select: null, source: { sprite: f.sprite, frame: f.frame, map: identityMapper(o.stroke.w, o.stroke.h), node: null } };
    this.flush(r);
    return this.commit(r, coalesce);
  }

  /** Whether a pixel selection exists. */
  editorHasSelection(): boolean {
    return this.editor.paint.selection.peek() !== null;
  }

  /** Forgets the pixel selection. */
  clearSelection(): void {
    this.editor.paint.selection.value = null;
  }

  /** Selects the whole sprite frame. */
  selectAll(): boolean {
    const f = this.frameRef();
    const doc = this.editor.doc.peek();
    const node = f === null || doc === null ? null : spriteNamed(doc.file.peek(), f.sprite);
    if (f === null || node === null) return false;
    this.editor.paint.selection.value = { ...f, rect: { x: 0, y: 0, w: node.width, h: node.height } };
    announce(`Selected all ${node.width} by ${node.height} pixels`);
    return true;
  }

  /** Copies the selected pixels. */
  copy(): boolean {
    const sel = this.editor.paint.selection.peek();
    const doc = this.editor.doc.peek();
    const node = sel === null || doc === null ? null : spriteNamed(doc.file.peek(), sel.sprite);
    const grid = sel === null || node === null ? null : gridOf(node, sel.frame);
    if (sel === null || grid === null) return false;
    this.editor.paint.clipboard = copyPixels(grid, sel.rect);
    announce(`Copied ${sel.rect.w} by ${sel.rect.h} pixels`);
    return true;
  }

  /** Copies the selected pixels and clears them. */
  cut(): boolean {
    if (!this.copy()) return false;
    return this.deleteSelection("Cut pixels");
  }

  /** Clears the selected pixels to transparent. */
  deleteSelection(label = "Delete pixels"): boolean {
    const sel = this.editor.paint.selection.peek();
    if (sel === null) return false;
    let blocked = false;
    const n = this.edit(label, (stroke, pal) => {
      if (pal.transparent === null) blocked = true;
      else clearPixels(stroke, sel.rect, pal.transparent.charCodeAt(0));
    });
    if (blocked) announce("This palette has no transparent character to clear with");
    else announce(`${label}: ${n} ${n === 1 ? "pixel" : "pixels"}`);
    return !blocked;
  }

  /**
   * Pastes the copied pixels with their top-left corner at `at` (the selection's corner, else the sprite's). Characters the
   * palette does not have are left out. The pasted block becomes the selection.
   */
  paste(at?: Pt): boolean {
    const clip = this.editor.paint.clipboard;
    const f = this.frameRef();
    if (clip === null || f === null) {
      announce("Nothing to paste: copy some pixels first");
      return false;
    }
    const sel = this.editor.paint.selection.peek();
    const to = at ?? (sel !== null && sel.sprite === f.sprite && sel.frame === f.frame ? { x: sel.rect.x, y: sel.rect.y } : { x: 0, y: 0 });
    const placed: { rect: PixelRect | null } = { rect: null };
    const n = this.edit("Paste pixels", (stroke, pal) => {
      const known = new Set(pal.colors.map((c) => c.char.charCodeAt(0)));
      const filtered = { w: clip.w, h: clip.h, data: clip.data.map((c) => (known.has(c) ? c : (pal.transparent ?? " ").charCodeAt(0))) };
      placed.rect = stampPixels(stroke, filtered, to.x, to.y, pal.transparent === null ? null : pal.transparent.charCodeAt(0));
    });
    if (placed.rect !== null) this.editor.paint.selection.value = { ...f, rect: placed.rect };
    announce(`Pasted ${n} ${n === 1 ? "pixel" : "pixels"}`);
    return true;
  }

  /** Moves the selected pixels by `(dx, dy)` (Alt+arrow keys). Steps in quick succession merge into one command. */
  nudgeSelection(dx: number, dy: number): boolean {
    const sel = this.editor.paint.selection.peek();
    if (sel === null) return false;
    const moved: { rect: PixelRect | null } = { rect: null };
    this.edit(
      "Move pixels",
      (stroke, pal) => {
        const clip = copyPixels(stroke.grid, sel.rect);
        const skip = pal.transparent === null ? null : pal.transparent.charCodeAt(0);
        if (skip !== null) clearPixels(stroke, sel.rect, skip);
        moved.rect = stampPixels(stroke, clip, sel.rect.x + dx, sel.rect.y + dy, skip);
      },
      "nudge-pixels",
    );
    this.editor.paint.selection.value = moved.rect === null ? null : { sprite: sel.sprite, frame: sel.frame, rect: moved.rect };
    return true;
  }
}

/** `k #1a1c2c`, or `. transparent`: how a palette color is named in announcements and labels. */
export function describeColor(pal: PaintPalette, char: string): string {
  const c = pal.colors.find((x) => x.char === char);
  return `${char} ${c === undefined || c.color === null ? "transparent" : c.color}`;
}
