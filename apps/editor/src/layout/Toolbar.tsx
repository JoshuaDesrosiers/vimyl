import type { ReactNode } from "react";
import { useEditor } from "../app/context";
import { TOOL_LABELS, type PaintTool } from "../paint/tools";
import { Button } from "../theme/Button";
import { PixelIcon } from "../theme/PixelIcon";
import { Seg } from "../theme/Seg";
import type { IconName } from "../theme/icons";
import { useSignalValue } from "../theme/use-signal";
import type { Mode } from "./layout";

/** The icon and shortcut letter of each paint tool. */
const TOOL_ICON: Readonly<Record<PaintTool, { icon: IconName; key: string }>> = {
  pencil: { icon: "pencil", key: "B" },
  eraser: { icon: "eraser", key: "E" },
  fill: { icon: "bucket", key: "G" },
  picker: { icon: "picker", key: "I" },
  line: { icon: "line", key: "L" },
  rect: { icon: "rect", key: "R" },
  marquee: { icon: "marquee", key: "M" },
};

/** The paint tools in the toolbar's groups: drawing, then shapes and selection. */
const DRAW_TOOLS: readonly PaintTool[] = ["pencil", "eraser", "fill", "picker"];
const SHAPE_TOOLS: readonly PaintTool[] = ["line", "rect", "marquee"];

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
  const view = useSignalValue(editor.view);
  const canPaint = useSignalValue(editor.canPaint);
  const off = !canPaint;
  // The tools are shown only in a drawing tab (or with Quick edit open). Elsewhere the select tool is the only one, so it is
  // implied: leaving a drawing tab puts it back (Editor.applyTab).
  const toolButton = (t: PaintTool) => (
    <button key={t} type="button" className="tool" aria-pressed={tool === t} title={`${TOOL_LABELS[t]} (${TOOL_ICON[t].key})`} aria-label={`${TOOL_LABELS[t]} tool`} aria-keyshortcuts={TOOL_ICON[t].key} onClick={() => editor.setTool(t)}>
      <PixelIcon name={TOOL_ICON[t].icon} />
    </button>
  );
  return (
    <section className="toolbar" aria-label="Toolbar">
      <div role="group" aria-label="Tools" style={{ display: "flex", gap: 2, alignItems: "center" }}>
        {off ? null : (
          <>
            <button type="button" className="tool" aria-pressed={tool === "select"} title="Select (V)" aria-label="Select tool" aria-keyshortcuts="V" onClick={() => (editor.tool.value = "select")}>
              <PixelIcon name="select" />
            </button>
            <span className="tsep" aria-hidden="true" />
            {DRAW_TOOLS.map(toolButton)}
            <span className="tsep" aria-hidden="true" />
            {SHAPE_TOOLS.map(toolButton)}
            <span className="tsep" aria-hidden="true" />
            <button type="button" className="tool" aria-pressed={mirrorX} title="Mirror X: paint both sides" aria-label="Mirror X" onClick={() => (editor.paint.mirrorX.value = !mirrorX)}>
              <PixelIcon name="mirrorX" />
            </button>
            <button type="button" className="tool" aria-pressed={mirrorY} title="Mirror Y: paint top and bottom" aria-label="Mirror Y" onClick={() => (editor.paint.mirrorY.value = !mirrorY)}>
              <PixelIcon name="mirrorY" />
            </button>
            <button type="button" className="tool" aria-pressed={filled} title="Filled rectangles" aria-label="Filled rectangles" onClick={() => (editor.paint.rectFilled.value = !filled)}>
              <PixelIcon name="frame" />
            </button>
            <span className="tsep" aria-hidden="true" />
          </>
        )}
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
          ]}
          value={view === "stage" && mode !== "code" ? mode : ("" as Mode)}
          onChange={(m: Mode) => editor.setMode(m)}
        />
      </div>
    </section>
  );
}
