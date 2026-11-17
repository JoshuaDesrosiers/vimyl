/**
 * The paint state the toolbar, the context palette, the source editor and the stage share: the chosen color, the mirror and
 * shape toggles, the chosen frame, the pixel cursor, the pixel selection, the pixel clipboard and the asset being painted.
 * Signals only; the work is in `PaintController`.
 */
import { signal } from "@preact/signals-react";
import type { NineSliceRule, PaintSurface } from "@griddle/render";
import type { PixelRect, Pt } from "./pixels";
import type { PixelClip } from "./select";

/** The asset the selected node shows, for the source editor. */
export interface PaintAsset {
  /** The selected node. */
  node: string;
  kind: PaintSurface["kind"];
  /** The sprite drawn right now (a state machine may have swapped it). */
  sprite: string;
  /** The frame the node displays. */
  frame: number;
  frameCount: number;
  w: number;
  h: number;
  rule: NineSliceRule | null;
}

/** A sprite frame. */
export interface FrameRef {
  sprite: string;
  frame: number;
}

/** The pixel selection: a rectangle of one sprite frame. */
export interface PixelSelection extends FrameRef {
  rect: PixelRect;
}

/**
 * Shared paint state.
 *
 * @example
 * editor.paint.color.value = "k";
 * editor.paint.mirrorX.value = true;
 */
export class PaintState {
  /** The paint color: a palette character. `null` until chosen, then the controller uses the palette's first opaque color. */
  readonly color = signal<string | null>(null);
  readonly mirrorX = signal(false);
  readonly mirrorY = signal(false);
  /** The rectangle tool fills its box. */
  readonly rectFilled = signal(false);
  /** The frame chosen with the source editor's chips; used instead of the displayed one while it names the same sprite. */
  readonly frameChoice = signal<FrameRef | null>(null);
  /** The keyboard pixel cursor on the stage, in artboard pixels. */
  readonly cursor = signal<Pt | null>(null);
  /** The keyboard pixel cursor in the source editor, in sprite pixels. */
  readonly sourceCursor = signal<Pt | null>(null);
  /** The pixel selection (select-pixels tool). */
  readonly selection = signal<PixelSelection | null>(null);
  /** The asset of the selected node, or `null` when none is paintable. */
  readonly asset = signal<PaintAsset | null>(null);
  /** Counts live changes of a stroke, so the source editor repaints while the pointer is down. */
  readonly live = signal(0);
  /** Pixels copied with Ctrl+C. */
  clipboard: PixelClip | null = null;
  /** The last pixel a pencil or eraser stroke ended on, for Shift+click lines. */
  last: { sprite: string; frame: number; pt: Pt } | null = null;
}
