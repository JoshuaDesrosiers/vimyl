/**
 * The Import action: bytes of a PNG or an Aseprite file go to the importer (a worker), and the outcome is added to the active document as
 * one undoable command.
 */
import type { Editor } from "../app/editor";
import { activePalette } from "../inspector/node-props";
import { announce } from "../theme/announce";
import { planImport } from "./import-plan";
import type { ImportOptions, PaletteSpec } from "./types";

/** The project's active palette as plain data for the worker, or `null` when the file has none. */
export function activePaletteSpec(editor: Pick<Editor, "doc">): PaletteSpec | null {
  const file = editor.doc.peek()?.file.peek();
  const pal = file === undefined ? null : activePalette(file);
  return pal === null ? null : { name: pal.name, entries: pal.entries.map((e) => ({ char: e.char, color: e.color })) };
}

/**
 * Imports one file. Returns true when something was added. Reasons for failure and warnings go to `editor.importNotes` and are
 * announced; the document is touched only by the one `Import` command at the end.
 *
 * @example
 * await importBytes(editor, "ghost.png", bytes, "auto");
 */
export async function importBytes(editor: Editor, name: string, bytes: Uint8Array, palette: ImportOptions["palette"]): Promise<boolean> {
  const doc = editor.doc.peek();
  if (doc === null || doc.readOnly) {
    announce("Open a file without syntax errors before importing");
    return false;
  }
  const out = await editor.importer.run({ name, bytes, options: { palette }, active: activePaletteSpec(editor) });
  editor.importNotes.value = out.diagnostics;
  if (!out.ok) {
    announce(`Import failed: ${out.diagnostics.find((d) => d.severity === "error")?.message ?? "the file could not be read"}`);
    return false;
  }
  // The document may have changed while the worker ran: plan against what is there now.
  const current = editor.doc.peek();
  const plan = current === null ? null : planImport(current.file.peek(), out, editor.project.peek().activeOwner.peek());
  if (current === null || plan === null || !current.run(`Import ${name}`, plan.ops)) {
    announce("Import failed: nothing could be added to the file");
    return false;
  }
  const notes = out.diagnostics.filter((d) => d.severity !== "error").length;
  announce(`${plan.summary}${notes > 0 ? `. ${notes} ${notes === 1 ? "note" : "notes"} below` : ""}`);
  return true;
}
