/**
 * Frame operations of a sprite (the drawing tab's filmstrip): add a blank frame, duplicate, delete and move frames. Each is one
 * `replaceDecl` of the sprite, so it is one undo step and the stage rebuilds the atlas from the new frames.
 */
import type { FileNode, FrameNode, SpriteNode } from "@griddle/lang";
import type { Op } from "../model/ops";
import { paletteFor } from "./pixels";

/** The sprite declaration and its index, when it is an inline grid (sprites `from` a PNG have no frames to edit here). */
function spriteAt(file: FileNode, name: string): { index: number; sprite: SpriteNode } | null {
  const index = file.decls.findIndex((d) => d.kind === "sprite" && d.name === name);
  const d = file.decls[index];
  return d !== undefined && d.kind === "sprite" && d.from === null ? { index, sprite: d } : null;
}

function replaced(file: FileNode, name: string, edit: (frames: FrameNode[], s: SpriteNode) => FrameNode[] | null): Op[] | null {
  const at = spriteAt(file, name);
  if (at === null) return null;
  const next = edit(at.sprite.frames.slice(), at.sprite);
  if (next === null) return null;
  return [{ t: "replaceDecl", index: at.index, decl: { ...at.sprite, frames: next } }];
}

const copy = (f: FrameNode): FrameNode => ({ kind: "frame", rows: f.rows.slice(), rowSpans: f.rowSpans.slice() });

/** Whether a sprite's frames can be edited here (it exists and is an inline grid). */
export function editableFrames(file: FileNode, name: string): boolean {
  return spriteAt(file, name) !== null;
}

/** A frame of the sprite's transparent character (`.` when its palette has none), inserted at `at`. */
export function addFrameOps(file: FileNode, name: string, at: number): Op[] | null {
  return replaced(file, name, (frames, s) => {
    const clear = paletteFor(file, s)?.transparent ?? ".";
    const rows = Array.from({ length: s.height }, () => clear.repeat(s.width));
    frames.splice(Math.max(0, Math.min(frames.length, at)), 0, { kind: "frame", rows, rowSpans: rows.map(() => s.span) });
    return frames;
  });
}

/** A copy of frame `i`, right after it. */
export function duplicateFrameOps(file: FileNode, name: string, i: number): Op[] | null {
  return replaced(file, name, (frames) => {
    const f = frames[i];
    if (f === undefined) return null;
    frames.splice(i + 1, 0, copy(f));
    return frames;
  });
}

/** Removes frame `i`. The last frame of a sprite cannot be removed. */
export function deleteFrameOps(file: FileNode, name: string, i: number): Op[] | null {
  return replaced(file, name, (frames) => {
    if (frames.length < 2 || frames[i] === undefined) return null;
    frames.splice(i, 1);
    return frames;
  });
}

/** Moves frame `i` to index `to`. */
export function moveFrameOps(file: FileNode, name: string, i: number, to: number): Op[] | null {
  return replaced(file, name, (frames) => {
    const f = frames[i];
    const j = Math.max(0, Math.min(frames.length - 1, to));
    if (f === undefined || j === i) return null;
    frames.splice(i, 1);
    frames.splice(j, 0, f);
    return frames;
  });
}
