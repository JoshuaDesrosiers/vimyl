import { useEditor } from "../app/context";
import { CodeView } from "../code/CodeView";
import { PlayBar } from "../play/PlayBar";
import { PlayFrame } from "../play/PlayFrame";
import { SpaceBar } from "../stage/SpaceBar";
import { Stage, type StageDepsOverride } from "../stage/Stage";
import { useSignalValue } from "../theme/use-signal";
import { Dock } from "./Dock";

/**
 * The center column: the space bar, the stage, and the dock (Animate mode) or the code view (Code mode). The stage stays
 * mounted in every mode, so its zoom, pan and the running scene are the same when you come back to Design.
 */
export function Center({ stageDeps }: { stageDeps?: StageDepsOverride } = {}) {
  const editor = useEditor();
  const mode = useSignalValue(editor.layout.mode);
  return (
    <section className="center" aria-label="Scene">
      <SpaceBar />
      <div className="stage" style={{ position: "relative" }}>
        <Stage {...(stageDeps !== undefined ? { deps: stageDeps } : {})} />
        <PlayFrame />
        <PlayBar />
        <div hidden={mode !== "code"} style={{ position: "absolute", inset: 0 }}>
          <CodeView />
        </div>
      </div>
      {mode === "animate" ? <Dock /> : null}
    </section>
  );
}
