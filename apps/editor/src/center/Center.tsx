import { useEditor } from "../app/context";
import { CodeView } from "../code/CodeView";
import { PlayBar } from "../play/PlayBar";
import { loadable, useLoaded } from "../theme/loadable";
import { SpaceBar } from "../stage/SpaceBar";
import { Stage, type StageDepsOverride } from "../stage/Stage";
import { useSignalValue } from "../theme/use-signal";
import { Dock } from "./Dock";


/** The play frame (an iframe and its transport) is needed once a scene plays: it loads when the browser is idle, and by pressing Play at the latest. */
export const playFrameChunk = loadable(() => import("../play/PlayFrame"));

/** The drawing tab (a sprite's frames at a large zoom, the palette) loads when the browser is idle, and when a sprite opens at the latest. */
export const drawViewChunk = loadable(() => import("../paint/DrawView"));
/** The Quick edit popover: the same, when it first opens. */
export const quickEditChunk = loadable(() => import("../paint/QuickEdit"));

/**
 * The center column. What it shows follows the active document tab: the space bar, the stage and (Animate) the dock for an
 * artboard or a prefab; the code editor for a `.grd` source or a script; the drawing editor for a sprite. The stage stays
 * mounted behind the other views, so its zoom, pan and the running scene are the same when you come back to it.
 */
export function Center({ stageDeps }: { stageDeps?: StageDepsOverride } = {}) {
  const editor = useEditor();
  const mode = useSignalValue(editor.layout.mode);
  const view = useSignalValue(editor.view);
  const quick = useSignalValue(editor.quickEdit);
  const playFrame = useLoaded(playFrameChunk);
  const draw = useLoaded(drawViewChunk, view !== "draw");
  const quickChunk = useLoaded(quickEditChunk, quick === null);
  return (
    <section className="center" aria-label="Scene">
      <SpaceBar />
      <div className="stage" style={{ position: "relative" }}>
        <Stage {...(stageDeps !== undefined ? { deps: stageDeps } : {})} />
        {playFrame !== null ? <playFrame.PlayFrame /> : null}
        <PlayBar />
        <div hidden={view !== "code"} style={{ position: "absolute", inset: 0 }}>
          <CodeView />
        </div>
        {view === "draw" ? draw !== null ? <draw.DrawView /> : <div className="draw-view" aria-busy="true" /> : null}
      </div>
      {mode === "animate" && view === "stage" ? <Dock /> : null}
      {quick !== null && quickChunk !== null ? <quickChunk.QuickEditPopover /> : null}
    </section>
  );
}
