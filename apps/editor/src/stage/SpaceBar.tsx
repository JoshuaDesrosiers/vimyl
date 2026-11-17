import { useEditor } from "../app/context";
import { Button } from "../theme/Button";
import { useSignalValue } from "../theme/use-signal";
import type { StageModel } from "./stage-model";

/** One of the space bar's checkboxes. */
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <label>
      <input type="checkbox" className="chk" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />
      {label}
    </label>
  );
}

function Controls({ m }: { m: StageModel }) {
  const label = useSignalValue(m.label);
  const grid = useSignalValue(m.grid);
  const colliders = useSignalValue(m.colliders);
  const fx = useSignalValue(m.fx);
  return (
    <>
      <Button small aria-label="Zoom out" title="Zoom out (Ctrl+-)" onClick={() => m.zoomStep(-1)}>
        -
      </Button>
      <span className="zoomv" data-testid="zoom">{label}</span>
      <Button small aria-label="Zoom in" title="Zoom in (Ctrl+=)" onClick={() => m.zoomStep(1)}>
        +
      </Button>
      <Button small title="Fit the artboard (Ctrl+0)" onClick={() => m.fit()}>
        Fit
      </Button>
      <span className="tsep" aria-hidden="true" />
      <Toggle label="grid" checked={grid} onChange={(v) => (m.grid.value = v)} />
      <Toggle label="colliders" checked={colliders} onChange={(v) => (m.colliders.value = v)} />
      <Toggle label="post-fx" checked={fx} onChange={(v) => (m.fx.value = v)} />
    </>
  );
}

/**
 * The bar above the stage: the active space, integer zoom with Fit, and the grid, collider and post-fx toggles.
 * Zoom is shown as a percentage of one device pixel per artboard pixel (600% is six device pixels).
 */
export function SpaceBar() {
  const editor = useEditor();
  const stage = useSignalValue(editor.stage);
  const project = useSignalValue(editor.project);
  const owner = useSignalValue(project.activeOwner);
  return (
    <div className="spacebar">
      <div className="space">
        <span className="px">{owner ?? "Scene"}</span>
      </div>
      <div className="sright" role="group" aria-label="Stage view">
        {stage !== null ? <Controls m={stage.model} /> : null}
      </div>
    </div>
  );
}
