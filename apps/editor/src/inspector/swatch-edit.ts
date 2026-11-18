import type { Doc } from "../model/doc";
import { activePalette } from "./node-props";

// The palette planners live with the paint tools (a lazy chunk); load them on the first color edit so the
// editor's first load does not grow.
let paletteModel: Promise<typeof import("../paint/palette-model")> | null = null;

/**
 * The inspector's swatch editor: changes the color of `char` in the active palette as an undoable command. A drag in
 * the picker (`phase` "start" ... "end") is one undo step; single edits coalesce per character.
 */
export function editSwatchOf(doc: Doc): (char: string, hex: string, phase?: "start" | "end") => void {
  let queue: Promise<void> = Promise.resolve();
  return (char, hex, phase) => {
    paletteModel ??= import("../paint/palette-model");
    queue = queue.then(async () => {
      const { setColorOp } = await paletteModel!;
      const key = `palette.color.${char}`;
      if (phase === "start") doc.history.beginGesture(key);
      const file = doc.file.peek();
      const pal = activePalette(file);
      if (pal !== null) {
        const op = setColorOp(file, pal.name, char, hex);
        if (op !== null) doc.run(`Set color ${char}`, [op], { coalesce: key });
      }
      if (phase === "end") doc.history.endGesture();
    });
  };
}
