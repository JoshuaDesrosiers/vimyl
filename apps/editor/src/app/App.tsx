import "../theme/tokens.css";
import { Center } from "../center/Center";
import { Inspector } from "../inspector/Inspector";
import { Shell } from "../layout/Shell";
import { LeftPanel } from "../panels/LeftPanel";
import { PlayTool } from "../play/PlayBar";
import type { StageDepsOverride } from "../stage/Stage";
import { StatusBar } from "../status/StatusBar";
import { EditorProvider } from "./context";
import type { Editor } from "./editor";
import { RecoveryNotice } from "./RecoveryNotice";

/**
 * The Griddle IDE: title bar, toolbar, hierarchy and data on the left, the stage and dock or code in the middle, the inspector
 * on the right, and the status bar. `stageDeps` lets a test replace how the stage mounts the runtime.
 */
export function App({ editor, stageDeps }: { editor: Editor; stageDeps?: StageDepsOverride }) {
  return (
    <EditorProvider editor={editor}>
      <Shell left={<LeftPanel />} center={<Center {...(stageDeps !== undefined ? { stageDeps } : {})} />} inspector={<Inspector />} status={<StatusBar />} tools={<PlayTool />} />
      <RecoveryNotice />
    </EditorProvider>
  );
}
