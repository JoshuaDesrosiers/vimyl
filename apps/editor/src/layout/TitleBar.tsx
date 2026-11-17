import { useEditor } from "../app/context";
import type { MenuEntry } from "../theme/Menu";
import { MenuButton } from "../theme/MenuButton";
import { Tabs, type TabItem } from "../theme/Tabs";
import { useComputedValue, useSignalValue } from "../theme/use-signal";

const FILE_MENU: MenuEntry[] = [
  { kind: "item", id: "new", label: "New project" },
  { kind: "item", id: "open", label: "Open…", hint: "Ctrl+O" },
  { kind: "separator" },
  { kind: "item", id: "newScript", label: "New script component" },
  { kind: "item", id: "save", label: "Save", hint: "Ctrl+S" },
  { kind: "item", id: "saveAs", label: "Save as…", hint: "Ctrl+Shift+S" },
  { kind: "item", id: "zip", label: "Download .zip" },
];

/** The pixel logo: a 3x3 grid of whole-pixel squares, drawn as SVG with crisp edges. */
function Logo() {
  const on = [0, 2, 4, 6, 8];
  return (
    <svg width="20" height="20" viewBox="0 0 9 9" shapeRendering="crispEdges" role="img" aria-label="Griddle">
      {Array.from({ length: 9 }, (_, i) => (
        <rect key={i} x={(i % 3) * 3} y={Math.floor(i / 3) * 3} width="2" height="2" fill={on.includes(i) ? "#fff" : "none"} stroke="#fff" strokeWidth="0.5" />
      ))}
    </svg>
  );
}

/**
 * The title bar: logo, file menu, one tab per open `.grd` document, and the saved state.
 */
export function TitleBar() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const docs = useSignalValue(project.docs);
  const active = useSignalValue(project.activeDoc);
  const dirty = useSignalValue(project.dirty);
  const busy = useSignalValue(editor.session.busy);
  const name = useSignalValue(project.name);
  // One flag per document, as a string, so the strip re-renders only when some document's unsaved state flips.
  const dirtyFlags = useComputedValue(() => project.docs.value.map((d) => (d.dirty.value ? "1" : "0")).join(""), [project]);
  const dirtyDocs = [...dirtyFlags].map((c) => c === "1");
  const tabs: TabItem[] = docs.map((d, i) => ({
    id: d.path,
    label: (
      <>
        <span>{d.name}</span>
        {dirtyDocs[i] ? <span className="x" aria-hidden="true">*</span> : null}
      </>
    ),
    name: dirtyDocs[i] ? `${d.name}, unsaved changes` : d.name,
    panelId: "stage-panel",
    className: "ftab",
  }));
  const pick = (id: string) => {
    switch (id) {
      case "new":
        if (editor.canUseFiles()) editor.session.newProject();
        break;
      case "open":
        editor.run("open");
        break;
      case "newScript":
        editor.run("newScript");
        break;
      case "save":
        editor.run("save");
        break;
      case "saveAs":
        editor.run("saveAs");
        break;
      case "zip":
        if (editor.canUseFiles()) void editor.session.exportZip();
        break;
    }
  };
  return (
    <header className="titlebar">
      <h1 className="sr">Griddle editor</h1>
      <div className="logo">
        <Logo />
      </div>
      <MenuButton label="File" entries={FILE_MENU} onPick={pick} className="ftab ftab-btn" wrapClassName="menu-wrap">
        <span>File</span>
      </MenuButton>
      {tabs.length > 0 ? <Tabs label="Open files" tabs={tabs} selected={active?.path ?? ""} onSelect={(id) => project.activate(id)} /> : null}
      <div className="saved dim" data-testid="saved-state">
        <span>{name}</span>
        <span>{busy ? "working" : dirty ? "unsaved changes" : "saved"}</span>
      </div>
    </header>
  );
}
