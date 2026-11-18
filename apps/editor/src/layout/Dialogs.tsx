import "./dialogs.css";
import { useEditor } from "../app/context";
import { Button } from "../theme/Button";
import { Dialog, PromptDialog } from "../theme/Dialog";
import { useSignalValue } from "../theme/use-signal";

/** The keyboard shortcuts sheet (`?`), grouped as the editor is. */
const SHORTCUTS: readonly { title: string; keys: readonly [string, string][] }[] = [
  { title: "Everywhere", keys: [["?", "this sheet"], ["Ctrl+S / Ctrl+Shift+S", "save / save as"], ["Ctrl+O", "open"], ["Ctrl+Z / Ctrl+Y", "undo / redo"], ["Ctrl+P", "quick open anything"], ["Space", "play / stop (tap)"], ["Esc", "stop"]] },
  { title: "Tabs", keys: [["Alt+W", "close tab"], ["Alt+Shift+T", "reopen closed tab"], ["Alt+PageDown / PageUp", "next / previous tab"], ["Alt+Shift+PageDown / PageUp", "move tab"], ["Delete (on a tab)", "close it"], ["Shift+F10 (on a tab)", "tab menu"]] },
  { title: "Modes and sidebar", keys: [["Alt+1 / Alt+2", "Design / Animate"], ["Alt+3", "open the .grd source"], ["Alt+Shift+1..5", "Hierarchy, Assets, Scripts, Animations, Data"]] },
  { title: "Stage", keys: [["Ctrl+= / Ctrl+- / Ctrl+0", "zoom in / out / fit (stage focused)"], ["Space+drag, two fingers", "pan"], ["Arrows", "nudge selection (Shift: 8 px)"], ["F2", "rename"], ["Ctrl+D", "duplicate"], ["Delete", "delete"]] },
  { title: "Drawing tab", keys: [["B E G I L R M", "pencil, eraser, fill, picker, line, rectangle, select pixels"], ["V", "select"], ["0..9", "palette colors (0 is transparent)"], [", / .", "previous / next frame"], ["Arrows + Space", "paint with the keyboard"]] },
  { title: "Animate", keys: [["Arrows (grid)", "move the cell"], ["Space (grid)", "play the timeline"], ["T / I / Delete (machine)", "new transition / initial state / delete"], ["Ctrl+wheel (machine)", "zoom; drag empty space to pan"]] },
];

/** The text prompt and the yes/no dialog of the editor (Editor.ask, Editor.confirm). Loaded on demand by the shell. */
export default function Dialogs() {
  const editor = useEditor();
  const prompt = useSignalValue(editor.prompt);
  const confirmation = useSignalValue(editor.confirmation);
  const sheet = useSignalValue(editor.shortcutsOpen);
  return (
    <>
      {sheet ? (
        <Dialog title="Keyboard shortcuts" onCancel={() => (editor.shortcutsOpen.value = false)}>
          <div className="keys-sheet">
            {SHORTCUTS.map((g) => (
              <section key={g.title} aria-label={g.title}>
                <h3 className="px">{g.title}</h3>
                <dl>
                  {g.keys.map(([k, what]) => (
                    <div key={k}>
                      <dt>
                        <kbd>{k}</kbd>
                      </dt>
                      <dd>{what}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button onClick={() => (editor.shortcutsOpen.value = false)}>Close</Button>
          </div>
        </Dialog>
      ) : null}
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
