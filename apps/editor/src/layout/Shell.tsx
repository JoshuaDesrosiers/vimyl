import { useEffect, type CSSProperties, type ReactNode } from "react";
import { useEditor } from "../app/context";
import { ownsUndo, shortcutFor, takesCommand } from "../app/shortcuts";
import { loadable, useLoaded } from "../theme/loadable";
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
/** The prompt and confirm dialogs load when the browser is idle (and at the latest when one opens): the first frame shows none. */
export const dialogsChunk = loadable(() => import("./Dialogs"));

export function Shell({ left, center, inspector, status, tools }: ShellProps) {
  const editor = useEditor();
  const l = editor.layout;
  const leftW = useSignalValue(l.left);
  const rightW = useSignalValue(l.right);
  const prompt = useSignalValue(editor.prompt);
  const confirmation = useSignalValue(editor.confirmation);
  const sheet = useSignalValue(editor.shortcutsOpen);
  const dialogs = useLoaded(dialogsChunk, prompt === null && confirmation === null && !sheet);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cmd = shortcutFor(e);
      if (cmd === null) return;
      if ((cmd === "undo" || cmd === "redo") && ownsUndo(e.target)) return;
      if (!takesCommand(cmd, e.target)) return;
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
      {dialogs !== null && (prompt !== null || confirmation !== null || sheet) ? <dialogs.default /> : null}
    </div>
  );
}
