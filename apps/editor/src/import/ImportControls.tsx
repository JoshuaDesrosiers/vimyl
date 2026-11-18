import { useEffect, useRef } from "react";
import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";
import type { ImportOptions } from "./types";

/** How each palette choice reads in the Assets "+" menu. */
export const PALETTE_CHOICES: readonly { value: ImportOptions["palette"]; label: string }[] = [
  { value: "auto", label: "Import PNG or Aseprite…" },
  { value: "active", label: "Import, matching the active palette…" },
  { value: "new", label: "Import into a new palette…" },
];

/**
 * The Import control of the Assets section: the Assets "+" menu chooses how colors become palette characters and asks for the
 * files (`editor.importRequest`); the files are read in a worker and added as one undoable command each. The notes of the last import (colors that were matched,
 * layers that were skipped, errors) stay listed under the button, in words.
 */
export function ImportControls() {
  const editor = useEditor();
  const notes = useSignalValue(editor.importNotes);
  const request = useSignalValue(editor.importRequest);
  const input = useRef<HTMLInputElement>(null);
  const seen = useRef(request);
  useEffect(() => {
    if (request !== seen.current) {
      seen.current = request;
      input.current?.click();
    }
  }, [request]);
  return (
    <div style={{ padding: notes.length > 0 ? "4px 10px 6px" : 0 }}>
      <input
        ref={input}
        type="file"
        accept=".png,.ase,.aseprite,image/png"
        multiple
        hidden
        aria-label="Files to import"
        onChange={async (e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = "";
          for (const f of files) {
            // The action (and the planner it uses) loads when the first file is chosen.
            const { importBytes } = await import("./import-action");
            await importBytes(editor, f.name, new Uint8Array(await f.arrayBuffer()), editor.importPalette.peek());
          }
        }}
      />
      {notes.length > 0 ? (
        <ul role="list" aria-label="Import notes" style={{ margin: 0, paddingLeft: 16 }}>
          {notes.map((d, i) => (
            <li key={i}>
              {d.severity === "error" ? "Error" : "Note"}: {d.message}
              {d.hint !== undefined ? ` (${d.hint})` : ""}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
