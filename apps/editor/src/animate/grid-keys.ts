/**
 * The keyboard model of the timeline grid. One focus cell (a track and a frame) moves with the arrows; the playhead follows it.
 * Everything a pointer can do has a key: add (K), delete, move the selected keys, select a box (Shift+arrows), select all, play.
 *
 * | Key | Does |
 * |---|---|
 * | Left / Right | cell and playhead one frame back / forward |
 * | Up / Down | cell to the track above / below |
 * | `,` / `.` | playhead one frame back / forward |
 * | Home / End | first / last frame |
 * | PageUp / PageDown | eight frames back / forward |
 * | Ctrl+Left / Right | jump to the previous / next key of the track |
 * | Shift+arrows | extend a box selection of keys from where Shift started |
 * | Alt+Left / Right | move the selected keys one frame (Alt+Shift: copy) |
 * | K | add a key on the focused track at the playhead |
 * | Enter | select (Shift: add to the selection) the key under the cell |
 * | Delete / Backspace | delete the selected keys (or the key under the cell) |
 * | Ctrl+A | select every key |
 * | Space | play / stop the preview |
 * | Escape | stop the preview, else clear the selection |
 */
import type { TimelineController } from "./timeline-controller";
import { BEAT } from "./grid-layout";
import { indexOfKey } from "./timeline-model";

/** The fields of a keyboard event the model reads. */
export interface KeyEventLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * Handles one key press on the grid. Returns true when the key was used (the caller then stops it, so Space does not also play the
 * scene and a tool letter does not change the tool).
 *
 * @example
 * if (gridKey(ctl, event)) event.preventDefault();
 */
export function gridKey(ctl: TimelineController, e: KeyEventLike): boolean {
  const tl = ctl.active.peek();
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && k === "a") {
    ctl.selectAll();
    return true;
  }
  if (tl === null) return k === " " || k === "Escape";
  const c = ctl.cell.peek();
  const extend = (track: number, frame: number): void => {
    const anchor = ctl.anchor ?? c;
    ctl.anchor = anchor;
    ctl.moveCell(track, frame);
    const to = ctl.cell.peek();
    ctl.boxSelect(anchor.track, to.track, anchor.frame, to.frame, "set");
  };
  switch (k) {
    case "ArrowLeft":
    case "ArrowRight": {
      const d = k === "ArrowLeft" ? -1 : 1;
      if (e.altKey && !mod) {
        ctl.moveSelected(d, e.shiftKey);
        return true;
      }
      if (mod) ctl.jumpKey(d);
      else if (e.shiftKey) extend(c.track, c.frame + d);
      else {
        ctl.anchor = null;
        ctl.moveCell(c.track, c.frame + d);
      }
      return true;
    }
    case "ArrowUp":
    case "ArrowDown": {
      const d = k === "ArrowUp" ? -1 : 1;
      if (e.shiftKey) extend(c.track + d, c.frame);
      else {
        ctl.anchor = null;
        ctl.moveCell(c.track + d, c.frame);
      }
      return true;
    }
    case "Home":
      ctl.moveCell(c.track, 0);
      return true;
    case "End":
      ctl.moveCell(c.track, tl.frames - 1);
      return true;
    case "PageUp":
      ctl.moveCell(c.track, c.frame - BEAT * 2);
      return true;
    case "PageDown":
      ctl.moveCell(c.track, c.frame + BEAT * 2);
      return true;
    case ",":
    case ".":
      if (mod || e.altKey) return false;
      ctl.moveCell(c.track, c.frame + (k === "," ? -1 : 1));
      return true;
    case "k":
      if (mod || e.altKey) return false;
      ctl.addKeyAtPlayhead(c.track);
      return true;
    case "Enter": {
      const t = tl.tracks[c.track];
      if (t !== undefined && indexOfKey(t.keys, c.frame) >= 0) ctl.selectKeys([{ track: c.track, frame: c.frame }], e.shiftKey ? "toggle" : "set");
      return true;
    }
    case "Delete":
    case "Backspace":
      ctl.deleteSelected();
      return true;
    case " ":
      ctl.togglePreview();
      return true;
    case "Escape":
      if (ctl.isPreviewing()) ctl.stopPreview(true);
      else ctl.clearSelection();
      return true;
  }
  return false;
}
