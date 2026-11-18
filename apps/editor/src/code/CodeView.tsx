import { useEffect, useState } from "react";
import { useEditor } from "../app/context";
import { codeTabDomId } from "../model/tabs";
import { loadable, useLoaded } from "../theme/loadable";
import { useSignalValue } from "../theme/use-signal";

/**
 * The code editor, its language modes, the TypeScript client and the Problems panel are one chunk. It loads the first time Code
 * mode opens (R4.2) and never before: the editor's first load does not carry CodeMirror.
 */
export const codeEditorChunk = loadable(() => import("./CodeEditorHost"));

/**
 * The code editor of the active `.grd` source or script tab (the tabs are the title bar's document tabs). The editors arrive
 * with the chunk the first time a code tab opens.
 */
export function CodeView() {
  const editor = useEditor();
  const view = useSignalValue(editor.view);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (view === "code") setEntered(true);
  }, [view]);
  return entered ? <CodeShell /> : null;
}

function CodeShell() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const scripts = useSignalValue(project.scripts);
  const active = useSignalValue(project.activeDoc);
  const tab = useSignalValue(editor.codeTab);
  const host = useLoaded(codeEditorChunk, false);
  const selected = tab !== null && scripts.has(tab) ? tab : (active?.path ?? "");
  return (
    <div className="code-view">
      <div className="code-body">{host === null ? (
          <div id="code-panel" role="tabpanel" aria-labelledby={codeTabDomId(selected)} aria-busy="true">
            <p className="dim" role="status" style={{ padding: 12 }}>
              Loading the code editor
            </p>
          </div>
        ) : (
          <host.default selected={selected} />
        )}</div>
    </div>
  );
}
