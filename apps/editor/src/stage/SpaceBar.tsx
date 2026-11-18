import { useEditor } from "../app/context";
import { VISION_LABELS, VISION_MODES, type VisionMode } from "../paint/vision";
import { announce } from "../theme/announce";
import { MenuButton } from "../theme/MenuButton";
import { PixelIcon } from "../theme/PixelIcon";
import type { IconName } from "../theme/icons";
import { useSignalValue } from "../theme/use-signal";
import type { StageModel } from "./stage-model";
import { DocTabs } from "../layout/DocTabs";

/** An on/off view switch drawn as a pixel icon (`aria-pressed`), named for assistive technology and in its tooltip. */
function Toggle({ label, icon, checked, onChange }: { label: string; icon: IconName; checked: boolean; onChange(v: boolean): void }) {
  return (
    <button type="button" className="vtog" aria-pressed={checked} aria-label={label} title={`${label}: ${checked ? "on" : "off"}`} onClick={() => onChange(!checked)}>
      <PixelIcon name={icon} />
    </button>
  );
}

function Controls({ m }: { m: StageModel }) {
  const label = useSignalValue(m.label);
  const grid = useSignalValue(m.grid);
  const colliders = useSignalValue(m.colliders);
  const fx = useSignalValue(m.fx);
  const vision = useSignalValue(m.vision);
  return (
    <>
      <button type="button" className="vbtn" aria-label="Zoom out" title="Zoom out (Ctrl+-)" onClick={() => m.zoomStep(-1)}>
        -
      </button>
      <span className="zoomv" data-testid="zoom">{label}</span>
      <button type="button" className="vbtn" aria-label="Zoom in" title="Zoom in (Ctrl+=)" onClick={() => m.zoomStep(1)}>
        +
      </button>
      <button type="button" className="vbtn fit" title="Fit the artboard (Ctrl+0)" onClick={() => m.fit()}>
        Fit
      </button>
      <span className="tsep" aria-hidden="true" />
      <Toggle label="grid" icon="grid" checked={grid} onChange={(v) => (m.grid.value = v)} />
      <Toggle label="colliders" icon="collider" checked={colliders} onChange={(v) => (m.colliders.value = v)} />
      <Toggle label="post-fx" icon="fx" checked={fx} onChange={(v) => (m.fx.value = v)} />
      <MenuButton
        label="Color vision preview"
        className={`vtog vision-btn${vision !== "none" ? " on" : ""}`}
        wrapClassName="menu-wrap"
        entries={VISION_MODES.map((v) => ({ kind: "item" as const, id: v, label: VISION_LABELS[v], checked: v === vision }))}
        onPick={(id) => {
          const mode = id as VisionMode;
          m.vision.value = mode;
          announce(mode === "none" ? "Color vision preview off" : `Previewing ${VISION_LABELS[mode]}`);
        }}
      >
        <PixelIcon name="eye" />
        <span className="sr">{`Color vision preview: ${VISION_LABELS[vision]}`}</span>
      </MenuButton>
    </>
  );
}

/**
 * The stage's view controls (in the title bar): integer zoom with Fit, and the grid, collider, post-fx and color vision toggles.
 * Zoom is shown as a percentage of one device pixel per artboard pixel (600% is six device pixels). Shown while a stage tab
 * (an artboard or a prefab) is active.
 */
export function StageControls() {
  const editor = useEditor();
  const stage = useSignalValue(editor.stage);
  const view = useSignalValue(editor.view);
  return (
    <div className="sright stage-controls" role="group" aria-label="Stage view" hidden={view !== "stage"}>
      {stage !== null ? <Controls m={stage.model} /> : null}
    </div>
  );
}

/** The bar above the center column: the document tabs (artboards, prefabs, sources, scripts, sprites). */
export function SpaceBar() {
  return (
    <div className="spacebar">
      <DocTabs />
    </div>
  );
}
