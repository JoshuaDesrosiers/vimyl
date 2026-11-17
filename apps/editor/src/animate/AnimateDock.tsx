import { useEffect, useMemo } from "react";
import "./animate.css";
import { useEditor } from "../app/context";
import { LIMITS } from "../layout/layout";
import { Splitter } from "../theme/Splitter";
import { Tabs } from "../theme/Tabs";
import { useSignalValue } from "../theme/use-signal";
import { MachineController } from "./machine-controller";
import { MachinePanel } from "./MachinePanel";
import type { DockTab } from "./state";
import { TimelineController } from "./timeline-controller";
import { TimelinePanel } from "./TimelinePanel";

/**
 * The dock of Animate mode: the Timeline and State machine tabs, and Play. It is the code that loads the first time Animate mode
 * opens, so none of the animation editors are in the editor's first load.
 *
 * Play runs a preview on the stage: on the Timeline tab the open timeline alone, on the State machine tab the whole machine with the
 * values of the Data panel. Stop restores the rest pose.
 */
export function AnimateDock() {
  const editor = useEditor();
  const a = editor.animate;
  const height = useSignalValue(editor.layout.dock);
  const tab = useSignalValue(a.tab);
  const preview = useSignalValue(a.preview);
  const playState = useSignalValue(editor.play.state);
  const tctl = useMemo(() => new TimelineController(editor), [editor]);
  const mctl = useMemo(() => new MachineController(editor), [editor]);
  useEffect(() => {
    const stopT = tctl.start();
    const stopM = mctl.start();
    return () => {
      stopM();
      stopT();
    };
  }, [tctl, mctl]);

  const running = preview !== "off";
  return (
    <section className="dock" aria-label="Animation dock" style={{ height }}>
      <Splitter label="Resize dock" orientation="horizontal" invert value={height} min={LIMITS.dock.min} max={LIMITS.dock.max} onChange={(v) => (editor.layout.dock.value = v)} />
      <div className="dock-h">
        <Tabs
          label="Dock"
          tabs={[
            { id: "timeline", label: "Timeline", panelId: "dock-panel", className: "dtab" },
            { id: "machine", label: "State machine", panelId: "dock-panel", className: "dtab" },
          ]}
          selected={tab}
          onSelect={(id) => {
            tctl.stopPreview(true);
            a.tab.value = id as DockTab;
          }}
        />
        <div className="dock-tools">
          <button
            type="button"
            className="btn sm"
            aria-pressed={running}
            disabled={playState !== "stopped"}
            title={playState !== "stopped" ? "Stop the scene first: it is playing" : tab === "timeline" ? "Play the open timeline alone. Stop restores the pose." : "Run the whole machine with the values of the Data panel. Stop restores the rest pose."}
            onClick={() => tctl.togglePreview()}
          >
            {running ? "Stop" : "Play"}
            <span className="sr">{tab === "timeline" ? " timeline" : " machine"}</span>
          </button>
        </div>
      </div>
      <div id="dock-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="dock-body flush">
        {tab === "timeline" ? <TimelinePanel ctl={tctl} /> : <MachinePanel ctl={mctl} preview={tctl} />}
      </div>
    </section>
  );
}