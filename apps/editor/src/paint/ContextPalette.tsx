import { useState } from "react";
import { useEditor } from "../app/context";
import { PALETTE_PRESETS } from "../inspector/node-props";
import { announce } from "../theme/announce";
import { Button } from "../theme/Button";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { PaletteDialog } from "./PaletteDialog";
import { paletteForSprite } from "./palette-of";
import { inkFor, swatchLabel } from "./swatch";

/**
 * The context palette, next to the stage while a paint tool is active: the colors of the palette the selected sprite draws with,
 * as buttons with their characters on them. The number keys 1 to 9 pick the first nine opaque colors and 0 the transparent one.
 * The preset menu re-colors the whole scene (a palette LUT swap at runtime, not saved), and "Edit" opens the palette editor.
 */
export function ContextPalette() {
  const editor = useEditor();
  const asset = useSignalValue(editor.paint.asset);
  const chosen = useSignalValue(editor.paint.color);
  const preset = useSignalValue(editor.preset);
  const pal = useComputedValue(() => {
    const file = editor.doc.value?.file.value ?? null;
    return file === null ? null : paletteForSprite(file, asset?.sprite ?? null);
  }, [editor, asset?.sprite]);
  const [editing, setEditing] = useState(false);
  if (pal === null) return null;
  const current = chosen !== null && pal.colors.some((c) => c.char === chosen) ? chosen : (pal.colors.find((c) => c.color !== null)?.char ?? null);
  let key = 0;
  return (
    <section className="ctx-palette" aria-label={`Palette ${pal.name}`}>
      <span className="px">{pal.name}</span>
      <div role="group" aria-label="Colors" className="ctx-swatches">
        {pal.colors.map((c) => {
          const n = c.color === null ? 0 : ++key;
          const number = c.color === null ? 0 : n <= 9 ? n : null;
          return (
            <button
              key={c.char}
              type="button"
              className={c.color === null ? "psw clear" : "psw"}
              aria-pressed={c.char === current}
              aria-label={swatchLabel(c, number)}
              {...(number !== null ? { "aria-keyshortcuts": String(number) } : {})}
              title={swatchLabel(c, number)}
              style={c.color === null ? undefined : { background: c.color, color: inkFor(c.color) }}
              onClick={() => {
                editor.paint.color.value = c.char;
                announce(`Color ${c.char} ${c.color ?? "transparent"}`);
              }}
            >
              {c.char}
            </button>
          );
        })}
      </div>
      <div className="ctx-row">
        <select
          className="inp"
          aria-label="Palette preset"
          value={preset}
          onChange={(e) => {
            editor.preset.value = e.currentTarget.value;
            announce(`Palette preset ${e.currentTarget.value === "artboard" ? "reset to the file's colors" : e.currentTarget.value}`);
          }}
        >
          <option value="artboard">artboard (file colors)</option>
          {PALETTE_PRESETS.map((p) => (
            <option key={p.name} value={p.name}>
              {p.label}
            </option>
          ))}
        </select>
        <Button small title="Add, remove and reorder colors, merge two characters" onClick={() => setEditing(true)}>
          Edit
        </Button>
      </div>
      {editing ? <PaletteDialog palette={pal.name} onClose={() => setEditing(false)} /> : null}
    </section>
  );
}
