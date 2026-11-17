import type { ReactNode } from "react";
import { useEditor } from "../app/context";
import { PAINT_TOOLS, TOOL_LABELS, type PaintTool } from "../paint/tools";
import { Button } from "../theme/Button";
import { Seg } from "../theme/Seg";
import { useSignalValue } from "../theme/use-signal";
import type { Mode } from "./layout";

/** The letter on each paint tool's button, which is also its shortcut. */
const TOOL_GLYPH: Readonly<Record<PaintTool, string>> = { pencil: "B", eraser: "E", fill: "G", picker: "I", line: "L", rect: "R", marquee: "M" };

/**
 * The toolbar: tools on the left (select, the paint tools, the mirror and shape toggles), Export and the mode switch on the right.
 * `extra` is where other panels add their tools (play).
 */
export function Toolbar({ extra }: { extra?: ReactNode }) {
  const editor = useEditor();
  const tool = useSignalValue(editor.tool);
  const mode = useSignalValue(editor.layout.mode);
  const mirrorX = useSignalValue(editor.paint.mirrorX);
  const mirrorY = useSignalValue(editor.paint.mirrorY);
  const filled = useSignalValue(editor.paint.rectFilled);
  return (
    <section className="toolbar" aria-label="Toolbar">
      <div role="group" aria-label="Tools" style={{ display: "flex", gap: 2 }}>
        <button type="button" className="tool" aria-pressed={tool === "select"} title="Select (V)" aria-label="Select tool" onClick={() => (editor.tool.value = "select")}>
          V
        </button>
        <span className="tsep" aria-hidden="true" />
        {PAINT_TOOLS.map((t) => (
          <button key={t} type="button" className="tool" aria-pressed={tool === t} title={`${TOOL_LABELS[t]} (${TOOL_GLYPH[t]})`} aria-label={`${TOOL_LABELS[t]} tool`} onClick={() => editor.setTool(t)}>
            {TOOL_GLYPH[t]}
          </button>
        ))}
        <span className="tsep" aria-hidden="true" />
        <button type="button" className="tool" aria-pressed={mirrorX} title="Mirror X: paint both sides" aria-label="Mirror X" onClick={() => (editor.paint.mirrorX.value = !mirrorX)}>
          MX
        </button>
        <button type="button" className="tool" aria-pressed={mirrorY} title="Mirror Y: paint top and bottom" aria-label="Mirror Y" onClick={() => (editor.paint.mirrorY.value = !mirrorY)}>
          MY
        </button>
        <button type="button" className="tool" aria-pressed={filled} title="Filled rectangles" aria-label="Filled rectangles" onClick={() => (editor.paint.rectFilled.value = !filled)}>
          FR
        </button>
        <span className="tsep" aria-hidden="true" />
        {extra}
      </div>
      <div className="tright">
        <Button variant="inv" title="Export the project as a .zip" onClick={() => editor.canUseFiles() && void editor.session.exportZip()}>
          Export
        </Button>
        <span className="tsep" aria-hidden="true" />
        <Seg
          label="Mode"
          options={[
            { value: "design", label: "Design", title: "Design mode (Alt+1)" },
            { value: "animate", label: "Animate", title: "Animate mode (Alt+2)" },
            { value: "code", label: "Code", title: "Code mode (Alt+3)" },
          ]}
          value={mode}
          onChange={(m: Mode) => editor.setMode(m)}
        />
      </div>
    </section>
  );
}
