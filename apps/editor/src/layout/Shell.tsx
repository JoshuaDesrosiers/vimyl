import { useEffect, type CSSProperties, type ReactNode } from "react";
import { useEditor } from "../app/context";
import { ownsUndo, shortcutFor } from "../app/shortcuts";
import { Button } from "../theme/Button";
import { Dialog, PromptDialog } from "../theme/Dialog";
import { Splitter } from "../theme/Splitter";
import { useSignalValue } from "../theme/use-signal";
import { LIMITS } from "./layout";
import { TitleBar } from "./TitleBar";
import { Toolbar } from "./Toolbar";

/** The regions the shell lays out; `App` fills them with the real panels. */
export interface ShellProps {
  /** Hierarchy, data, scripts, animations and assets. */
  left: ReactNode;
  /** Space bar, stage, dock or code view. */
  center: ReactNode;
  inspector: ReactNode;
  status: ReactNode;
  /** Extra toolbar tools (play). */
  tools?: ReactNode;
}

/**
 * The frame of the IDE (design/mockup.html): title bar, toolbar, three columns with keyboard-operable splitters, and the
 * status bar. Panel sizes persist per project. The regions stay mounted when the mode changes, so selection and
 * scroll positions survive Design, Animate and Code.
 *
 * There is no profile, account, invite or agent UI anywhere in it.
 */
export function Shell({ left, center, inspector, status, tools }: ShellProps) {
  const editor = useEditor();
  const l = editor.layout;
  const leftW = useSignalValue(l.left);
  const rightW = useSignalValue(l.right);
  const prompt = useSignalValue(editor.prompt);
  const confirmation = useSignalValue(editor.confirmation);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cmd = shortcutFor(e);
      if (cmd === null) return;
      if ((cmd === "undo" || cmd === "redo") && ownsUndo(e.target)) return;
      e.preventDefault();
      if (cmd === "togglePlay" && e.key === " ") editor.space.down();
      else editor.run(cmd);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === " " && editor.space.up()) editor.run("togglePlay");
    };
    const onBlur = () => editor.space.cancel();
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [editor]);

  const vars = { "--left": `${leftW}px`, "--right": `${rightW}px` } as CSSProperties;
  return (
    <div className="app" style={vars}>
      <TitleBar />
      <Toolbar extra={tools} />
      <main className="main">
        {left}
        <Splitter label="Resize left panel" value={leftW} min={LIMITS.left.min} max={LIMITS.left.max} onChange={(v) => (l.left.value = v)} />
        {center}
        <Splitter label="Resize inspector" value={rightW} min={LIMITS.right.min} max={LIMITS.right.max} invert onChange={(v) => (l.right.value = v)} />
        {inspector}
      </main>
      {status}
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
    </div>
  );
}
