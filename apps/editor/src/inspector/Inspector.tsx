import { useMemo } from "react";
import { useEditor } from "../app/context";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { ArtboardInspector } from "./ArtboardInspector";
import { loadable, useLoaded } from "../theme/loadable";
import { targetsOf } from "./multi";

/** The node inspector (properties, components and their generated fields) is not on the path of the first frame, which shows the artboard. It is fetched when the browser is idle and at the latest on the first selection. */
export const nodeInspector = loadable(() => import("./NodeInspector"));

/**
 * The inspector column. With nothing selected it shows the artboard, the palette preset, the physics world and the runtime
 * stats; with nodes or a prefab selected it shows them (all of them at once, for a multi-selection).
 */
export function Inspector() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const items = useSignalValue(project.selection.items);
  const owner = useSignalValue(project.activeOwner);
  const file = useComputedValue(() => project.activeDoc.value?.file.value ?? null, [project]);
  const targets = useMemo(() => targetsOf(items), [items]);
  const node = useLoaded(nodeInspector, targets.length === 0);
  return (
    <aside className="inspector" aria-label="Inspector">
      {file === null ? (
        <p className="dim" style={{ padding: 10 }}>No document is open.</p>
      ) : targets.length === 0 ? (
        <ArtboardInspector file={file} owner={owner} />
      ) : node === null ? (
        <p className="dim" role="status" aria-busy="true" style={{ padding: 10 }}>Loading the inspector</p>
      ) : (
        <node.NodeInspector targets={targets} file={file} />
      )}
    </aside>
  );
}
