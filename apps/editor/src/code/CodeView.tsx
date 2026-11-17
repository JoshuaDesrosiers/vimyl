import { useEffect, useState } from "react";
import { useEditor } from "../app/context";
import { Tabs, type TabItem } from "../theme/Tabs";
import { loadable, useLoaded } from "../theme/loadable";
import { useSignalValue } from "../theme/use-signal";

/**
 * The code editor, its language modes, the TypeScript client and the Problems panel are one chunk. It loads the first time Code
 * mode opens (R4.2) and never before: the editor's first load does not carry CodeMirror.
 */
export const codeEditorChunk = loadable(() => import("./CodeEditorHost"));

/**
 * Code mode: a tab for every `.grd` file and every script, and the editor of the one chosen. Nothing here is heavy: the tab strip is
 * made from the project, and the editors arrive with the chunk.
 */
export function CodeView() {
  const editor = useEditor();
  const mode = useSignalValue(editor.layout.mode);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (mode === "code") setEntered(true);
  }, [mode]);
  return entered ? <CodeShell /> : null;
}

function CodeShell() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const docs = useSignalValue(project.docs);
  const scripts = useSignalValue(project.scripts);
  const active = useSignalValue(project.activeDoc);
  const tab = useSignalValue(editor.codeTab);
  const host = useLoaded(codeEditorChunk, false);
  const selected = tab !== null && scripts.has(tab) ? tab : (active?.path ?? "");
  const tabs: TabItem[] = [
    ...docs.map((d) => ({ id: d.path, label: d.name, panelId: "code-panel" })),
    ...[...scripts.keys()].map((p) => ({ id: p, label: p.replace(/^scripts\//, ""), panelId: "code-panel" })),
  ];
  return (
    <div className="code-view">
      <div className="code-tabs">
        <Tabs
          label="Source files"
          tabs={tabs}
          selected={selected}
          onSelect={(id) => {
            if (scripts.has(id)) editor.codeTab.value = id;
            else {
              project.activate(id);
              editor.codeTab.value = null;
            }
          }}
        />
        <span className="dim" style={{ marginLeft: "auto", padding: "0 12px", alignSelf: "center" }}>
          {selected.endsWith(".grd") ? "live, edits the scene" : "script"}
        </span>
      </div>
      <div className="code-body">{host === null ? (
          <div id="code-panel" role="tabpanel" aria-labelledby={`tab-${selected}`} aria-busy="true">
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
