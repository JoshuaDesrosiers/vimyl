import "./code.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { effect, signal } from "@preact/signals-react";
import { useEditor } from "../app/context";
import type { Editor } from "../app/editor";
import { announce } from "../theme/announce";
import { codeTabDomId } from "../model/tabs";
import { useSignalValue } from "../theme/use-signal";
import { CodeEditor, type CodeEditorHandle } from "./CodeEditor";
import { codeSessionOf, type CodeServices, type CodeSession } from "./code-session";
import { baseExtensions, grdExtensions, tsExtensions } from "./editor-extensions";
import type { Problem } from "./problems";
import { ProblemsPanel } from "./ProblemsPanel";

/** The problem list before the session exists. */
const NO_PROBLEMS = signal<Problem[]>([]);

/** The line and column (1-based) of `class Name` in a script, or the first line. */
export function classPosition(text: string, name: string): { line: number; col: number } {
  const m = new RegExp(`\\bclass\\s+(${name})\\b`).exec(text);
  if (m === null) return { line: 1, col: 1 };
  const before = text.slice(0, m.index + m[0].length - name.length);
  const line = before.split("\n").length;
  return { line, col: before.length - before.lastIndexOf("\n") };
}

interface TabProps {
  session: CodeSession;
  path: string;
  kind: "grd" | "ts";
  shown: boolean;
}

/** One file's editor. It stays alive while its tab is hidden, so the cursor, folds and undo history are where they were. */
function TabEditor({ session, path, kind, shown }: TabProps) {
  const editor = useEditor();
  const handle = useRef<CodeEditorHandle>(null);
  const project = editor.project.peek();
  const sync = kind === "grd" ? session.sync(path) : null;
  const initial = useMemo(() => (kind === "grd" ? sync!.text() : (project.scripts.peek().get(path)?.text ?? "")), [kind, path, project, sync]);
  const extensions = useMemo(() => {
    const save = (): void => {
      sync?.flush();
      void session.pipeline.flush();
    };
    const base = baseExtensions(kind === "grd" ? `${path} source, editable` : `${path} script, editable`, save);
    if (kind === "grd") {
      const goto = (type: string): void => openComponent(editor, session, type);
      return [...base, ...grdExtensions(session, path, goto)];
    }
    return [
      ...base,
      ...tsExtensions(session, path, (d) => {
        if (d.editable) {
          const text = editor.project.peek().scripts.peek().get(d.path)?.text ?? "";
          const before = text.slice(0, d.from);
          editor.gotoSource(d.path, before.split("\n").length, d.from - before.lastIndexOf("\n"));
        } else announce("That is defined in the engine's types, which are read-only");
      }),
    ];
  }, [kind, path, editor, session, sync]);

  // Visual to text: the document changed some other way (the inspector, undo, the stage).
  useEffect(() => {
    if (sync === null) return;
    return sync.onVisualChange((t) => handle.current?.setText(t));
  }, [sync]);
  // A script replaced from outside (opened, renamed by the file system).
  useEffect(() => {
    if (kind !== "ts") return;
    return effect(() => {
      const s = editor.project.value.scripts.value.get(path);
      if (s !== undefined && handle.current !== null && s.text !== handle.current.text()) handle.current.setText(s.text);
    });
  }, [kind, path, editor]);
  // Leaving a `.grd` tab parses what was typed.
  useEffect(() => {
    if (!shown) sync?.flush();
  }, [shown, sync]);
  // Go to a place.
  const goto = useSignalValue(editor.codeGoto);
  const seen = useRef(0);
  useEffect(() => {
    if (goto === null || goto.seq === seen.current || goto.path !== path || !shown) return;
    seen.current = goto.seq;
    handle.current?.reveal(goto.line, goto.col, true);
  }, [goto, path, shown]);

  return (
    <div className="code-pane" hidden={!shown} id={shown ? "code-panel" : undefined} role={shown ? "tabpanel" : undefined} aria-labelledby={shown ? codeTabDomId(path) : undefined}>
      <CodeEditor
        ref={handle}
        initial={initial}
        extensions={extensions}
        onText={(text) => {
          if (sync !== null) sync.edit(text);
          else project.setScript(path, text);
        }}
      />
    </div>
  );
}

/** Go to definition from a component type in the `.grd`: opens the script that declares it. */
export function openComponent(editor: Editor, session: CodeSession, type: string): void {
  const schema = editor.project.peek().registry.peek().get(type);
  const src = schema?.source;
  if (schema === undefined || src === undefined || src === "builtin") {
    announce(schema === undefined ? `${type} is not a known component` : `${type} is a built-in component: it has no script`);
    return;
  }
  const path = src.script.replace(/^\.\//, "");
  const text = editor.project.peek().scripts.peek().get(path)?.text ?? "";
  const at = classPosition(text, type);
  void session;
  editor.gotoSource(path, at.line, at.col);
}

/**
 * The inside of Code mode: one editor per open file and the Problems panel. This is the lazy chunk of Code mode (CodeMirror, the
 * `.grd` language, the TypeScript client); `CodeView` loads it the first time the mode opens.
 */
export default function CodeEditorHost({ selected, services }: { selected: string; services?: CodeServices }) {
  const editor = useEditor();
  const [session, setSession] = useState<CodeSession | null>(null);
  useEffect(() => {
    let live = true;
    void codeSessionOf(editor, services).then((s) => live && setSession(s));
    return () => {
      live = false;
    };
  }, [editor, services]);
  const project = useSignalValue(editor.project);
  const docs = useSignalValue(project.docs);
  const scripts = useSignalValue(project.scripts);
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    setVisited((v) => (v.has(selected) ? v : new Set(v).add(selected)));
  }, [selected]);
  const problems = useSignalValue(session?.problems ?? NO_PROBLEMS);
  const lastCount = useRef(-1);
  useEffect(() => {
    const n = problems.filter((p) => p.severity === "error").length;
    if (lastCount.current >= 0 && n !== lastCount.current) announce(n === 0 ? "No errors" : `${n} ${n === 1 ? "error" : "errors"}`);
    lastCount.current = n;
  }, [problems]);
  if (session === null) {
    return (
      <div id="code-panel" role="tabpanel" aria-labelledby={`tab-${selected}`} aria-busy="true">
        <p className="dim" role="status" style={{ padding: 12 }}>
          Loading the code editor
        </p>
      </div>
    );
  }
  const paths = [...docs.map((d) => d.path), ...scripts.keys()];
  return (
    <>
      <div className="code-panes">
        {paths
          .filter((p) => visited.has(p) || p === selected)
          .map((p) => (
            <TabEditor key={p} session={session} path={p} kind={p.endsWith(".grd") ? "grd" : "ts"} shown={p === selected} />
          ))}
      </div>
      <ProblemsPanel problems={problems} />
    </>
  );
}
