import { useEditor } from "../app/context";
import { Button } from "../theme/Button";
import { Dialog, PromptDialog } from "../theme/Dialog";
import { useSignalValue } from "../theme/use-signal";

/** The text prompt and the yes/no dialog of the editor (Editor.ask, Editor.confirm). Loaded on demand by the shell. */
export default function Dialogs() {
  const editor = useEditor();
  const prompt = useSignalValue(editor.prompt);
  const confirmation = useSignalValue(editor.confirmation);
  return (
    <>
      {prompt !== null ? (
        <PromptDialog
          title={prompt.title}
          label={prompt.label}
          {...(prompt.initial !== undefined ? { initial: prompt.initial } : {})}
          {...(prompt.confirm !== undefined ? { confirm: prompt.confirm } : {})}
          {...(prompt.validate !== undefined ? { validate: prompt.validate } : {})}
          onSubmit={(v) => {
            editor.closePrompt();
            prompt.onSubmit(v);
          }}
          onCancel={() => editor.closePrompt()}
        />
      ) : null}
      {confirmation !== null ? (
        <Dialog title={confirmation.title} onCancel={() => (editor.confirmation.value = null)}>
          <p style={{ margin: 0, maxWidth: 360 }}>{confirmation.message}</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button onClick={() => (editor.confirmation.value = null)}>Cancel</Button>
            <Button
              variant="inv"
              data-autofocus
              onClick={() => {
                editor.confirmation.value = null;
                confirmation.onConfirm();
              }}
            >
              {confirmation.confirm}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
