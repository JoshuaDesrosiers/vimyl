/**
 * The pointer on the timeline grid, as a small state machine with no DOM: a press on a key selects it and starts moving the
 * selection, a press on an empty cell adds a key there, a drag from anywhere that is not a key draws a selection box. All edits go
 * through the controller, so a drag of keys is one command and one undo step.
 */
import { signal } from "@preact/signals-react";
import { ROW_H, clampFrame, frameAtX, trackAtY, type GridView } from "./grid-layout";
import type { TimelineController } from "./timeline-controller";
import { clampDelta, indexOfKey, type KeyRef } from "./timeline-model";

/** The modifier keys of a press. */
export interface Mods {
  shift: boolean;
  /** Ctrl or Cmd. */
  ctrl: boolean;
  /** Alt: copy the keys instead of moving them. */
  alt: boolean;
}

/** A rectangle in viewport pixels (the selection box). */
export interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A drag of keys in progress. */
export interface KeyDrag {
  refs: readonly KeyRef[];
  /** Whole frames, already clamped to what fits in the timeline. */
  delta: number;
  copy: boolean;
}

/** How far a pointer travels (in CSS pixels) before a press becomes a drag. */
export const DRAG_SLOP = 3;

type State =
  | { kind: "keys"; refs: KeyRef[]; startFrame: number; collapseTo: KeyRef | null; moved: boolean; copy: boolean }
  | { kind: "cell"; track: number; frame: number; x: number; y: number; mods: Mods }
  | { kind: "box"; x0: number; y0: number; mods: Mods };

/**
 * Pointer gestures on the key grid.
 *
 * @example
 * const g = new GridGesture(ctl, () => view);
 * g.down(120, 30, { shift: false, ctrl: false, alt: false });
 * g.move(160, 30);
 * g.up();
 */
export class GridGesture {
  /** The keys being dragged and where they would land, for the painter. */
  readonly drag = signal<KeyDrag | null>(null);
  /** The selection box being drawn, in viewport pixels. */
  readonly box = signal<PixelBox | null>(null);
  private state: State | null = null;

  constructor(
    private readonly ctl: TimelineController,
    private readonly view: () => GridView,
  ) {}

  /** True while a gesture is in progress. */
  get active(): boolean {
    return this.state !== null;
  }

  private cellAt(x: number, y: number): { track: number; frame: number } | null {
    const tl = this.ctl.active.peek();
    if (tl === null) return null;
    const v = this.view();
    const track = trackAtY(v, y, tl.tracks.length);
    const frame = frameAtX(v, x);
    return track < 0 || frame < 0 || frame >= tl.frames ? null : { track, frame };
  }

  /** A press at viewport position (x, y). */
  down(x: number, y: number, mods: Mods): void {
    const tl = this.ctl.active.peek();
    if (tl === null) return;
    const cell = this.cellAt(x, y);
    if (cell !== null) {
      const hasKey = indexOfKey(tl.tracks[cell.track]!.keys, cell.frame) >= 0;
      if (hasKey) {
        const ref = { track: cell.track, frame: cell.frame };
        const selected = this.ctl.selectedRefs();
        const isSelected = selected.some((r) => r.track === ref.track && r.frame === ref.frame);
        let collapseTo: KeyRef | null = null;
        if (mods.shift || mods.ctrl) {
          this.ctl.selectKeys([ref], "toggle");
        } else if (!isSelected) {
          this.ctl.selectKeys([ref], "set");
        } else if (selected.length > 1) {
          // Pressing one of several selected keys moves them all; a click without a drag selects just this one on release.
          collapseTo = ref;
        }
        this.ctl.moveCell(cell.track, cell.frame);
        const refs = this.ctl.selectedRefs();
        if (refs.some((r) => r.track === ref.track && r.frame === ref.frame)) {
          this.state = { kind: "keys", refs, startFrame: cell.frame, collapseTo, moved: false, copy: mods.alt };
        }
        return;
      }
      this.state = { kind: "cell", track: cell.track, frame: cell.frame, x, y, mods };
      return;
    }
    this.state = { kind: "box", x0: x, y0: y, mods };
  }

  /** The pointer moved to (x, y) while pressed. */
  move(x: number, y: number): void {
    const s = this.state;
    const tl = this.ctl.active.peek();
    if (s === null || tl === null) return;
    if (s.kind === "keys") {
      const delta = clampDelta(tl, s.refs, frameAtX(this.view(), x) - s.startFrame);
      if (delta !== 0) s.moved = true;
      const cur = this.drag.peek();
      if (cur === null || cur.delta !== delta || cur.copy !== s.copy) this.drag.value = { refs: s.refs, delta, copy: s.copy };
      return;
    }
    if (s.kind === "cell") {
      if (Math.abs(x - s.x) < DRAG_SLOP && Math.abs(y - s.y) < DRAG_SLOP) return;
      this.state = { kind: "box", x0: s.x, y0: s.y, mods: s.mods };
    }
    const b = this.state as Extract<State, { kind: "box" }>;
    this.box.value = { x0: b.x0, y0: b.y0, x1: x, y1: y };
  }

  /** The button was released. */
  up(): void {
    const s = this.state;
    this.state = null;
    const drag = this.drag.peek();
    const box = this.box.peek();
    this.drag.value = null;
    this.box.value = null;
    const tl = this.ctl.active.peek();
    if (s === null || tl === null) return;
    if (s.kind === "keys") {
      if (drag !== null && drag.delta !== 0) this.ctl.moveSelected(drag.delta, drag.copy);
      else if (s.collapseTo !== null && !s.moved) this.ctl.selectKeys([s.collapseTo], "set");
      return;
    }
    if (s.kind === "cell") {
      this.ctl.moveCell(s.track, s.frame);
      this.ctl.addKey(s.track, s.frame);
      return;
    }
    if (box !== null) {
      const v = this.view();
      const t = (y: number): number => Math.max(0, Math.min(tl.tracks.length - 1, Math.floor((y + v.scrollY) / ROW_H)));
      const f = (x: number): number => clampFrame(frameAtX(v, x), tl.frames);
      this.ctl.boxSelect(t(box.y0), t(box.y1), f(box.x0), f(box.x1), s.mods.shift || s.mods.ctrl ? "add" : "set");
    } else if (!s.mods.shift && !s.mods.ctrl) this.ctl.clearSelection();
  }

  /** The gesture was interrupted (Escape, lost capture): nothing changes. */
  cancel(): void {
    this.state = null;
    this.drag.value = null;
    this.box.value = null;
  }
}
