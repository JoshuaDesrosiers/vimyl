import { useMemo } from "react";
import { useEditor } from "../app/context";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { ArtboardInspector } from "./ArtboardInspector";
import { NodeInspector } from "./NodeInspector";
import { targetsOf } from "./multi";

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
  return (
    <aside className="inspector" aria-label="Inspector">
      {file === null ? (
        <p className="dim" style={{ padding: 10 }}>No document is open.</p>
      ) : targets.length === 0 ? (
        <ArtboardInspector file={file} owner={owner} />
      ) : (
        <NodeInspector targets={targets} file={file} />
      )}
    </aside>
  );
}
