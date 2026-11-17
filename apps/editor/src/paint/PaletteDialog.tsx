import { useId, useState } from "react";
import { useEditor } from "../app/context";
import { PALETTE_PRESETS } from "../inspector/node-props";
import { announce } from "../theme/announce";
import { Button } from "../theme/Button";
import { Dialog } from "../theme/Dialog";
import { useComputedValue } from "../theme/use-signal";
import { addColorOp, applyPresetOps, backgroundChar, charProblem, moveColorOp, normalizeHex, paletteDecl, paletteWarnings, pixelCount, referenceProblem, remapOps, removeColorOps, setColorOp } from "./palette-model";
import { toPaintPalette } from "./pixels";
import { inkFor } from "./swatch";

/** One color row: a swatch, its character, an editable hex value, how many pixels use it, and move and remove buttons. */
function Row({ char, color, index, last, pixels, onColor, onMove, onRemove }: { char: string; color: string; index: number; last: boolean; pixels: number; onColor(hex: string): void; onMove(to: number): void; onRemove(): void }) {
  const [text, setText] = useState(color);
  const transparent = color === "transparent";
  return (
    <li style={{ display: "grid", gridTemplateColumns: "24px 24px 1fr 64px auto", gap: 6, alignItems: "center" }}>
      <span aria-hidden="true" className={transparent ? "psw clear" : "psw"} style={transparent ? undefined : { background: color, color: inkFor(color) }}>
        {char}
      </span>
      <span title="palette character">{char}</span>
      <input
        className="inp"
        aria-label={`Color of ${char}`}
        value={text}
        disabled={transparent}
        spellCheck={false}
        onChange={(e) => setText(e.currentTarget.value)}
        onBlur={() => (normalizeHex(text) === null ? setText(color) : text !== color && onColor(text))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (normalizeHex(text) === null) setText(color);
            else onColor(text);
          }
        }}
      />
      <span className="dim">{pixels} px</span>
      <span style={{ display: "flex", gap: 2 }}>
        <button type="button" className="mini" aria-label={`Move ${char} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
          ^
        </button>
        <button type="button" className="mini" aria-label={`Move ${char} down`} disabled={last} onClick={() => onMove(index + 1)}>
          v
        </button>
        <button type="button" className="mini" aria-label={`Remove ${char}`} onClick={onRemove}>
          x
        </button>
      </span>
    </li>
  );
}

/**
 * The palette editor: add, remove and reorder colors, change a color, merge two characters across all sprites, and write a preset
 * into the file. It lists contrast warnings in words. Every change is one undo step.
 */
export function PaletteDialog({ palette, onClose }: { palette: string; onClose(): void }) {
  const editor = useEditor();
  const file = useComputedValue(() => editor.doc.value?.file.value ?? null, [editor]);
  const [error, setError] = useState("");
  const [newColor, setNewColor] = useState("#");
  const [newChar, setNewChar] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [keep, setKeep] = useState(false);
  const [into, setInto] = useState("");
  const [preset, setPreset] = useState(PALETTE_PRESETS[0]!.name);
  const errId = useId();
  const decl = file === null ? null : paletteDecl(file, palette);
  const doc = editor.doc.peek();
  if (file === null || decl === null || doc === null) {
    return (
      <Dialog title="Edit palette" onCancel={onClose}>
        <p style={{ margin: 0 }}>This palette is not in the file any more.</p>
        <Button onClick={onClose}>Close</Button>
      </Dialog>
    );
  }
  const entries = decl.decl.entries;
  const chars = entries.map((e) => e.char);
  const transparent = entries.find((e) => e.color === "transparent")?.char ?? null;
  const fallback = into !== "" && chars.includes(into) ? into : (transparent ?? chars[0] ?? "");
  const warnings = paletteWarnings(toPaintPalette(decl.decl), backgroundChar(file));

  const fail = (message: string) => {
    setError(message);
    announce(`Error: ${message}`);
  };
  const run = (label: string, ops: Parameters<typeof doc.run>[1], done: string): boolean => {
    if (ops.length === 0 || !doc.run(label, ops)) return false;
    setError("");
    announce(done);
    return true;
  };

  return (
    <Dialog title={`Edit palette ${palette}`} onCancel={onClose}>
      <div style={{ display: "grid", gap: 10, width: 460, maxWidth: "80vw", maxHeight: "70vh", overflow: "auto" }}>
        <ul role="list" aria-label="Colors" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
          {entries.map((e, i) => (
            <Row
              key={e.char}
              char={e.char}
              color={e.color}
              index={i}
              last={i === entries.length - 1}
              pixels={pixelCount(file, palette, e.char)}
              onColor={(hex) => {
                const op = setColorOp(file, palette, e.char, hex);
                if (op === null) fail(`${hex} is not a color. Use #rrggbb.`);
                else run(`Change color ${e.char}`, [op], `Color ${e.char} is now ${normalizeHex(hex)}`);
              }}
              onMove={(at) => {
                const op = moveColorOp(file, palette, e.char, at);
                if (op !== null) run(`Move color ${e.char}`, [op], `Moved ${e.char} to place ${at + 1} of ${entries.length}`);
              }}
              onRemove={() => {
                if (chars.length < 2) return fail("A palette needs at least one color.");
                const target = fallback === e.char ? (chars.find((c) => c !== e.char) ?? "") : fallback;
                const why = referenceProblem(file, palette, e.char, target);
                if (why !== null) return fail(why);
                if (!run(`Remove color ${e.char}`, removeColorOps(file, palette, e.char, target), `Removed ${e.char}; its pixels are now ${target}`)) fail(`Could not remove ${e.char}.`);
              }}
            />
          ))}
        </ul>

        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span>Pixels of a removed color become</span>
          <select className="inp" style={{ width: 70 }} aria-label="Replacement for a removed color" value={fallback} onChange={(e) => setInto(e.currentTarget.value)}>
            {chars.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <form
          aria-label="Add a color"
          style={{ display: "flex", gap: 6, alignItems: "end" }}
          onSubmit={(e) => {
            e.preventDefault();
            const hex = normalizeHex(newColor);
            if (hex === null) return fail(`${newColor} is not a color. Use #rrggbb.`);
            const wanted = newChar === "" ? undefined : newChar;
            if (wanted !== undefined) {
              const why = charProblem(chars, wanted);
              if (why !== null) return fail(why);
            }
            const op = addColorOp(file, palette, hex, wanted);
            if (op === null) return fail("This palette has no character left for another color.");
            run("Add color", [op], `Added ${hex}`);
            setNewColor("#");
            setNewChar("");
          }}
        >
          <label style={{ display: "grid", gap: 2, flex: 1 }}>
            <span className="dim">New color</span>
            <input className="inp" value={newColor} onChange={(e) => setNewColor(e.currentTarget.value)} spellCheck={false} />
          </label>
          <label style={{ display: "grid", gap: 2, width: 90 }}>
            <span className="dim">Character</span>
            <input className="inp" value={newChar} maxLength={1} placeholder="auto" onChange={(e) => setNewChar(e.currentTarget.value)} />
          </label>
          <Button type="submit">Add color</Button>
        </form>

        <form
          aria-label="Merge two characters"
          style={{ display: "flex", gap: 6, alignItems: "end", flexWrap: "wrap" }}
          onSubmit={(e) => {
            e.preventDefault();
            const a = from === "" ? (chars[0] ?? "") : from;
            const b = to === "" ? (chars[1] ?? "") : to;
            if (a === b) return fail("Choose two different characters to merge.");
            const why = keep ? null : referenceProblem(file, palette, a, b);
            if (why !== null) return fail(why);
            const ops = remapOps(file, palette, a, b, keep);
            const n = pixelCount(file, palette, a);
            if (!run(`Merge ${a} into ${b}`, ops, `Merged ${a} into ${b}: ${n} ${n === 1 ? "pixel" : "pixels"} changed`)) fail(`Nothing to merge: ${a} is not used.`);
          }}
        >
          <label style={{ display: "grid", gap: 2 }}>
            <span className="dim">Merge</span>
            <select className="inp" style={{ width: 70 }} aria-label="Merge this character" value={from === "" ? (chars[0] ?? "") : from} onChange={(e) => setFrom(e.currentTarget.value)}>
              {chars.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: 2 }}>
            <span className="dim">into</span>
            <select className="inp" style={{ width: 70 }} aria-label="into this character" value={to === "" ? (chars[1] ?? "") : to} onChange={(e) => setTo(e.currentTarget.value)}>
              {chars.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" className="chk" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} />
            keep the first color
          </label>
          <Button type="submit">Merge in all sprites</Button>
        </form>

        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <select className="inp" style={{ width: 140 }} aria-label="Preset to write into the file" value={preset} onChange={(e) => setPreset(e.currentTarget.value)}>
            {PALETTE_PRESETS.map((p) => (
              <option key={p.name} value={p.name}>
                {p.label}
              </option>
            ))}
          </select>
          <Button
            title="Write the preset's colors into this file's palettes (the preset menu only previews them)"
            onClick={() => {
              const def = PALETTE_PRESETS.find((p) => p.name === preset);
              if (def === undefined || !run(`Apply preset ${def.label}`, applyPresetOps(file, def), `Preset ${def.label} written into the palette`)) fail("That preset changes nothing here.");
            }}
          >
            Apply preset to file
          </Button>
        </div>

        <div>
          <div className="px" style={{ color: "var(--acc)", marginBottom: 4 }}>
            Warnings
          </div>
          {warnings.length === 0 ? <p style={{ margin: 0 }}>No contrast problems.</p> : null}
          <ul role="list" aria-label="Palette warnings" style={{ margin: 0, paddingLeft: 18 }}>
            {warnings.map((w, i) => (
              <li key={i}>Warning: {w.message}</li>
            ))}
          </ul>
        </div>

        <div id={errId} role="alert" style={{ minHeight: 18, color: "var(--acc-pink)" }}>
          {error !== "" ? `Error: ${error}` : ""}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button variant="inv" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
