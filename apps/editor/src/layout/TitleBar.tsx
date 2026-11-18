import { useEditor } from "../app/context";
import type { MenuEntry } from "../theme/Menu";
import { MenuButton } from "../theme/MenuButton";
import { useSignalValue } from "../theme/use-signal";
import { StageControls } from "../stage/SpaceBar";

const FILE_MENU: MenuEntry[] = [
  { kind: "item", id: "new", label: "New project" },
  { kind: "item", id: "open", label: "Open…", hint: "Ctrl+O" },
  { kind: "separator" },
  { kind: "item", id: "newScript", label: "New script component" },
  { kind: "item", id: "save", label: "Save", hint: "Ctrl+S" },
  { kind: "item", id: "saveAs", label: "Save as…", hint: "Ctrl+Shift+S" },
  { kind: "item", id: "zip", label: "Download .zip" },
];

/**
 * The title bar: file menu, the stage view controls (zoom, grid, colliders, post-fx, vision), and the saved state. The
 * document tabs are in the bar above the center column.
 */
export function TitleBar() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const dirty = useSignalValue(project.dirty);
  const busy = useSignalValue(editor.session.busy);
  const name = useSignalValue(project.name);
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
      <MenuButton label="File" entries={FILE_MENU} onPick={pick} className="ftab ftab-btn" wrapClassName="menu-wrap">
        <span>File</span>
      </MenuButton>
      <StageControls />
      <div className="saved dim" data-testid="saved-state">
        <span>{name}</span>
        <span>{busy ? "working" : dirty ? "unsaved changes" : "saved"}</span>
      </div>
    </header>
  );
}
