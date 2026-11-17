import { useRef } from "react";
import { useEditor } from "../app/context";
import { Button } from "../theme/Button";
import { useSignalValue } from "../theme/use-signal";
import type { ImportOptions } from "./types";

/** How each palette choice reads in the menu. */
const PALETTE_CHOICES: readonly { value: ImportOptions["palette"]; label: string }[] = [
  { value: "auto", label: "automatic" },
  { value: "active", label: "match the active palette" },
  { value: "new", label: "make a new palette" },
];

/**
 * The Import control of the Assets section: pick PNG or Aseprite files, choose how their colors become palette characters, and the
 * files are read in a worker and added as one undoable command each. The notes of the last import (colors that were matched,
 * layers that were skipped, errors) stay listed under the button, in words.
 */
export function ImportControls() {
  const editor = useEditor();
  const notes = useSignalValue(editor.importNotes);
  const mode = useSignalValue(editor.importPalette);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div style={{ padding: "4px 10px 6px", display: "grid", gap: 6 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <Button small title="Import PNG or Aseprite files as sprites" onClick={() => input.current?.click()}>
          Import...
        </Button>
        <select className="inp" aria-label="Palette for imported images" value={mode} onChange={(e) => (editor.importPalette.value = e.currentTarget.value as ImportOptions["palette"])} style={{ minWidth: 0 }}>
          {PALETTE_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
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
      </div>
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
