import { useRef, type KeyboardEvent } from "react";
import { useEditor } from "../app/context";
import type { SideView } from "../app/editor";
import { PixelIcon } from "../theme/PixelIcon";
import { listKey } from "../theme/controls-nav";
import type { IconName } from "../theme/icons";
import { loadable, useLoaded } from "../theme/loadable";
import { useSignalValue } from "../theme/use-signal";
import { HierarchyPanel } from "./HierarchyPanel";

/** Data, Scripts, Animations and Assets: loaded when the browser is idle, and at the latest when one is chosen. */
export const sidePanelsChunk = loadable(() => import("./side-panels"));

/** The rail's sections, in order, with their icons. */
export const SIDE_VIEWS: readonly { id: SideView; label: string; icon: IconName }[] = [
  { id: "hierarchy", label: "Hierarchy", icon: "tree" },
  { id: "assets", label: "Assets", icon: "folder" },
  { id: "scripts", label: "Scripts", icon: "script" },
  { id: "animations", label: "Animations", icon: "anim" },
  { id: "data", label: "Data", icon: "data" },
];

/**
 * The left column: an icon rail (like Canva's or VS Code's activity bar) and the one section it shows: Hierarchy, Assets,
 * Scripts, Animations or Data. The rail is a vertical `tablist` (arrow keys, Home, End). It stays mounted in every mode.
 */
export function LeftPanel() {
  const editor = useEditor();
  const view = useSignalValue(editor.sideView);
  const side = useLoaded(sidePanelsChunk, view === "hierarchy");
  const refs = useRef(new Map<SideView, HTMLButtonElement>());
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = listKey(e.key, i, SIDE_VIEWS.length, "vertical");
    if (n < 0) return;
    e.preventDefault();
    const v = SIDE_VIEWS[n]!.id;
    editor.sideView.value = v;
    refs.current.get(v)?.focus();
  };
  const current = SIDE_VIEWS.find((v) => v.id === view)!;
  return (
    <aside className="left" aria-label="Project">
      <div className="rail" role="tablist" aria-label="Sidebar" aria-orientation="vertical">
        {SIDE_VIEWS.map((v, i) => (
          <button
            key={v.id}
            ref={(el) => {
              if (el) refs.current.set(v.id, el);
              else refs.current.delete(v.id);
            }}
            type="button"
            role="tab"
            id={`side-${v.id}`}
            data-k={v.id}
            aria-selected={v.id === view}
            aria-controls="side-panel"
            aria-label={v.label}
            title={`${v.label} (Alt+Shift+${i + 1})`}
            aria-keyshortcuts={`Alt+Shift+${i + 1}`}
            tabIndex={v.id === view ? 0 : -1}
            onClick={() => (editor.sideView.value = v.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            <PixelIcon name={v.icon} />
          </button>
        ))}
      </div>
      <div className="left-scroll" data-testid="left-scroll" id="side-panel" role="tabpanel" aria-labelledby={`side-${current.id}`}>
        {view === "hierarchy" ? (
          <HierarchyPanel />
        ) : side === null ? (
          <p className="dim" role="status" style={{ padding: 10 }}>
            Loading
          </p>
        ) : view === "data" ? (
          <side.DataPanel />
        ) : view === "scripts" ? (
          <side.ScriptsPanel />
        ) : view === "animations" ? (
          <side.AnimationsPanel />
        ) : (
          <side.AssetsPanel />
        )}
      </div>
    </aside>
  );
}
