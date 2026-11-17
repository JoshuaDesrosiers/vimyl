/**
 * Which palette the paint tools use. Small on purpose: the editor's entry needs it for the number keys, while the planners that edit
 * palettes (`palette-model.ts`) load with the paint panels.
 */
import type { ReadonlySignal } from "@preact/signals-react";
import type { FileNode } from "@griddle/lang";
import { activePalette } from "../inspector/node-props";
import type { Doc } from "../model/doc";
import type { PaintState } from "./paint-state";
import { paletteFor, spriteNamed, toPaintPalette, type PaintPalette } from "./pixels";

/** What `paintPaletteOf` reads from the editor. */
export interface PaletteSource {
  doc: ReadonlySignal<Doc | null>;
  paint: PaintState;
}

/**
 * The palette the paint tools use now: the one of the sprite the selected node shows, else the artboard's palette.
 *
 * @example
 * const pal = paintPaletteOf(editor); // { name: "sweetie", colors: [...], transparent: "." }
 */
export function paintPaletteOf(editor: PaletteSource): PaintPalette | null {
  const doc = editor.doc.peek();
  return doc === null ? null : paletteForSprite(doc.file.peek(), editor.paint.asset.peek()?.sprite ?? null);
}

/** The palette of `sprite` in `file`, or (for no sprite, or one the file lacks) the artboard's palette. */
export function paletteForSprite(file: FileNode, sprite: string | null): PaintPalette | null {
  const s = sprite === null ? null : spriteNamed(file, sprite);
  if (s !== null) return paletteFor(file, s);
  const pal = activePalette(file);
  return pal === null ? null : toPaintPalette(pal);
}
