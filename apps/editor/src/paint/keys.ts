/**
 * Keyboard painting: arrow keys move a pixel cursor, Space paints, Enter confirms a selection (requirement R1.3).
 *
 * With the pencil, eraser, line and rectangle tools, Space starts a gesture where the cursor is and releasing it ends it, so holding
 * Space and pressing arrows draws a line, and a tap paints one pixel. Fill and picker act on the tap. With the select-pixels tool
 * Space starts a marquee (or grabs the selected pixels when the cursor is inside the selection) that stays active until Enter,
 * Space again or Escape: arrows size or move it. Shift makes arrow steps eight pixels. Erasing from the keyboard is the eraser tool
 * (E). Delete clears the selection, Alt+arrows move the selected pixels, and Ctrl+C, Ctrl+X, Ctrl+V and Ctrl+A copy, cut, paste and
 * select all.
 *
 * Used by the stage (cursor in artboard pixels) and by the source editor (cursor in sprite pixels).
 */
import type { Signal } from "@preact/signals-react";
import { announce } from "../theme/announce";
import type { PaintController, PaintSource } from "./paint-controller";
import type { Pt } from "./pixels";

/** The fields of a keyboard event the painter reads. */
export interface PaintKey {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat?: boolean;
}

/** Where a painter's cursor lives and what Space paints. */
export interface KeySurface {
  /** The pixel cursor. */
  cursor: Signal<Pt | null>;
  /** The cursor's range: pixels `0..w-1` and `0..h-1`. */
  size(): { w: number; h: number };
  /** Where the cursor starts the first time. */
  start(): Pt;
  /** What a gesture at `p` paints, or `null` when nothing is paintable there. */
  source(p: Pt): PaintSource | null;
  /** Whether keys are handled (a paint tool is active and the scene is stopped). */
  enabled(): boolean;
}

const ARROWS: Readonly<Record<string, Pt>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

/**
 * The keyboard side of painting.
 *
 * @example
 * const keys = new PaintKeys(controller, surface);
 * if (keys.keyDown(event)) event.preventDefault();
 */
export class PaintKeys {
  /** A select-pixels gesture started with Space stays running until it is confirmed. */
  private sticky = false;

  constructor(
    private readonly ctl: PaintController,
    private readonly surface: KeySurface,
  ) {}

  private place(): Pt {
    const c = this.surface.cursor.peek();
    if (c !== null) return c;
    const s = this.surface.start();
    this.surface.cursor.value = s;
    return s;
  }

  /** Handles a key press. Returns true when the key was used (the caller prevents its default and stops it). */
  keyDown(e: PaintKey): boolean {
    if (!this.surface.enabled()) return false;
    const tool = this.ctl.tool;
    if (tool === null) return false;
    const mod = e.ctrlKey || e.metaKey;
    const arrow = ARROWS[e.key];
    if (arrow !== undefined && !mod) {
      const a = e.altKey ? this.nudge(arrow, e.shiftKey) : false;
      if (a) return true;
      if (e.altKey) return false;
      const step = e.shiftKey ? 8 : 1;
      const { w, h } = this.surface.size();
      const c = this.place();
      const next = { x: Math.min(w - 1, Math.max(0, c.x + arrow.x * step)), y: Math.min(h - 1, Math.max(0, c.y + arrow.y * step)) };
      this.surface.cursor.value = next;
      if (this.ctl.running) this.ctl.move([next]);
      announce(`Pixel ${next.x}, ${next.y}`);
      return true;
    }
    if (mod && tool === "marquee") {
      const k = e.key.toLowerCase();
      if (k === "c") return this.ctl.copy() || true;
      if (k === "x") return this.ctl.cut() || true;
      if (k === "v") {
        // Paste where the cursor is: the cursor is in surface pixels, the paste in sprite pixels.
        const c = this.surface.cursor.peek();
        const src = c === null ? null : this.surface.source(c);
        const at = c === null || src === null ? null : src.map(c.x, c.y, true);
        return this.ctl.paste(at ?? undefined) || true;
      }
      if (k === "a") return this.ctl.selectAll() || true;
      return false;
    }
    if (mod || e.altKey) return false;
    if (e.key === " ") {
      if (e.repeat === true) return true;
      return this.space(e);
    }
    if (e.key === "Enter") {
      if (this.ctl.running) {
        this.sticky = false;
        this.ctl.end();
        announce("Selection confirmed");
        return true;
      }
      if (tool === "marquee" && this.ctl.editorHasSelection()) {
        announce("Selection confirmed");
        return true;
      }
      return false;
    }
    if (e.key === "Escape") {
      if (this.ctl.running) {
        this.sticky = false;
        this.ctl.cancel();
        announce("Cancelled");
        return true;
      }
      if (tool === "marquee" && this.ctl.editorHasSelection()) {
        this.ctl.clearSelection();
        announce("Selection cleared");
        return true;
      }
      return false;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && tool === "marquee") return this.ctl.deleteSelection() || true;
    return false;
  }

  private space(e: PaintKey): boolean {
    const p = this.place();
    const tool = this.ctl.tool;
    if (tool === "marquee") {
      if (this.ctl.running) {
        this.sticky = false;
        this.ctl.end();
        announce("Selection confirmed");
        return true;
      }
      const src = this.surface.source(p);
      if (src === null) {
        announce("Nothing to select here");
        return true;
      }
      this.sticky = this.ctl.begin(src, p, { button: 0, shift: e.shiftKey, alt: false });
      if (this.sticky) announce("Selecting: arrow keys size the selection, Enter confirms");
      return true;
    }
    if (this.ctl.running) return true;
    const src = this.surface.source(p);
    if (src === null) {
      announce("Nothing paintable here. Paint works on sprites, nine-slices and progress fills.");
      return true;
    }
    this.ctl.begin(src, p, { button: 0, shift: e.shiftKey, alt: false });
    return true;
  }

  /** Alt+arrow: moves the selected pixels one pixel (eight with Shift). */
  private nudge(d: Pt, big: boolean): boolean {
    if (this.ctl.tool !== "marquee") return false;
    const step = big ? 8 : 1;
    return this.ctl.nudgeSelection(d.x * step, d.y * step);
  }

  /** Handles a key release: letting go of Space ends a gesture (the select-pixels gesture waits for Enter). */
  keyUp(e: PaintKey): boolean {
    if (e.key !== " " || !this.surface.enabled()) return false;
    if (this.ctl.tool === "marquee" || this.sticky) return false;
    if (!this.ctl.running) return false;
    this.ctl.end();
    return true;
  }
}
