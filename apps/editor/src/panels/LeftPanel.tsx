import { DataPanel } from "./DataPanel";
import { HierarchyPanel } from "./HierarchyPanel";
import { AnimationsPanel, AssetsPanel, ScriptsPanel } from "./ListSections";

/**
 * The left column: Hierarchy, Data, Scripts, Animations, Assets. It stays mounted in every mode, so its scroll
 * position and the open sections survive switching between Design, Animate and Code.
 */
export function LeftPanel() {
  return (
    <aside className="left" aria-label="Project">
      <div className="left-scroll" data-testid="left-scroll">
        <HierarchyPanel />
        <DataPanel />
        <ScriptsPanel />
        <AnimationsPanel />
        <AssetsPanel />
      </div>
    </aside>
  );
}
