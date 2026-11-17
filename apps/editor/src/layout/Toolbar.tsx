import type { ReactNode } from "react";
import { useEditor } from "../app/context";
import { Button } from "../theme/Button";
import { Seg } from "../theme/Seg";
import { useSignalValue } from "../theme/use-signal";
import type { Mode } from "./layout";

/**
 * The toolbar: tools on the left, Export and the mode switch on the right. `extra` is where other panels add their
 * tools (play, and later the paint tools).
 */
export function Toolbar({ extra }: { extra?: ReactNode }) {
  const editor = useEditor();
  const tool = useSignalValue(editor.tool);
  const mode = useSignalValue(editor.layout.mode);
  return (
    <section className="toolbar" aria-label="Toolbar">
      <div role="group" aria-label="Tools" style={{ display: "flex", gap: 2 }}>
        <button type="button" className="tool" aria-pressed={tool === "select"} title="Select (V)" aria-label="Select tool" onClick={() => (editor.tool.value = "select")}>
          V
        </button>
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
