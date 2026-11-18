import { useEditor } from "./context";
import { Button } from "../theme/Button";
import { useSignalValue } from "../theme/use-signal";

/**
 * Offers the unsaved changes an earlier session left in the recovery draft: restore them, or throw them away. Nothing is
 * restored or deleted without a choice.
 */
export function RecoveryNotice() {
  const editor = useEditor();
  const draft = useSignalValue(editor.session.pendingDraft);
  if (draft === null) return null;
  return (
    <div role="region" aria-label="Recovered changes" style={{ position: "fixed", left: 12, bottom: 38, zIndex: 40, background: "var(--bk)", border: "1px solid var(--line)", borderRadius: 8, boxShadow: "var(--shadow)", padding: 10, display: "grid", gap: 8, maxWidth: 360 }}>
      <span>
        Unsaved changes to <b>{draft.name}</b> from {new Date(draft.savedAt).toLocaleString()} were recovered.
      </span>
      <div style={{ display: "flex", gap: 8 }}>
        <Button variant="inv" onClick={() => void editor.session.restoreDraft(draft)}>
          Restore
        </Button>
        <Button onClick={() => void editor.session.dismissDraft()}>Dismiss</Button>
      </div>
    </div>
  );
}
