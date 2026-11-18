import { useEffect, useRef, useState } from "react";
import { announce, liveMessage } from "../theme/announce";
import { useEditor } from "../app/context";
import { artboardOf } from "../inspector/artboard-ops";
import { useComputedValue, useDeferredRead, useSignalValue } from "../theme/use-signal";
import { cursorLabel, nativeLabel, physicsLabel, problemLine, problemSummary, runLabel, toolHint, usesPhysics } from "./status-model";

/** The resolution label, from the artboard the stage actually runs. */
function Native({ stage, scale }: { stage: NonNullable<ReturnType<typeof useEditor>["stage"]["value"]>; scale: number }) {
  const a = useSignalValue(stage.model.artboard);
  return <span className="dim">{nativeLabel(a.w, a.h, scale)}</span>;
}

/**
 * The status bar: run state with its pip, the polite live region, cursor position, a hint for the tool, then the frame time,
 * physics and resolution. The live region is the one place state changes, saves, play and stop, and errors are announced
 * (`announce()`); the pip blinks only while playing and not at all when the user asked for reduced motion.
 */
export function StatusBar() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const playState = useSignalValue(editor.play.state);
  const machines = useSignalValue(editor.play.machines);
  const stats = useSignalValue(editor.stats);
  const cursor = useSignalValue(editor.cursor);
  const mode = useSignalValue(editor.layout.mode);
  const tool = useSignalValue(editor.tool);
  const message = useSignalValue(liveMessage);
  const doc = useSignalValue(editor.doc);
  const registry = useSignalValue(project.registry);
  const owner = useSignalValue(project.activeOwner);
  const stage = useSignalValue(editor.stage);
  // Validating the whole file on every change of a drag would cost more than it tells: the list follows once the edits pause.
  const problems = useDeferredRead(doc !== null ? doc.file : null, () => (doc === null ? [] : doc.problems.peek()), 150);
  const file = useComputedValue(() => project.activeDoc.value?.file.value ?? null, [project]);
  const [open, setOpen] = useState(false);
  const summary = problemSummary(problems);
  const lastErrors = useRef(0);

  // A problem that appears after an edit is announced; one that was already there is not repeated.
  useEffect(() => {
    if (summary.errors > lastErrors.current) announce(`${summary.errors} ${summary.errors === 1 ? "error" : "errors"} in ${doc?.name ?? "the file"}: ${problems.find((d) => d.severity === "error")?.message ?? ""}`);
    lastErrors.current = summary.errors;
  }, [summary.errors, doc, problems]);

  const board = file !== null ? (artboardOf(file, owner)?.board ?? null) : null;
  const uses = file !== null && usesPhysics(file, owner, registry);
  const playing = playState === "playing";

  return (
    <footer className="status" role="contentinfo">
      <span data-testid="run-state">
        <span className={playing ? "pip blink" : "pip"} aria-hidden="true" />
        <span>{runLabel(playState, machines, stats.entities)}</span>
      </span>
      <span className="sr" role="status" aria-live="polite" aria-atomic="true" data-testid="live-region">
        {message}
      </span>
      <span className="dim" data-testid="cursor">{cursorLabel(cursor)}</span>
      <span className="dim hint">{toolHint(mode, playing, tool)}</span>
      <span style={{ position: "relative" }}>
        <button type="button" className="mini" aria-expanded={open} aria-controls="problems-list" onClick={() => setOpen((o) => !o)} style={{ color: "inherit", background: "none", border: "1px solid transparent", cursor: "pointer", padding: "0 4px" }}>
          {summary.text}
        </button>
        {open ? (
          <div id="problems-list" role="region" aria-label="Problems" style={{ position: "absolute", bottom: 26, left: 0, minWidth: 360, maxHeight: 240, overflow: "auto", background: "var(--bk)", border: "1px solid var(--line)", borderRadius: 6, boxShadow: "var(--shadow)", padding: 6, zIndex: 30 }}>
            {problems.length === 0 ? <p style={{ margin: 0 }}>No problems.</p> : null}
            <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {problems.slice(0, 200).map((d, i) => (
                <li key={i}>{problemLine(d)}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </span>
      <div className="stright">
        <span data-testid="frame-ms">frame {stats.ms.toFixed(2)} ms</span>
        <span className="dim">{physicsLabel(board, uses)}</span>
        {stage !== null ? <Native stage={stage} scale={stats.scale} /> : <span className="dim">{nativeLabel(board?.width ?? 0, board?.height ?? 0, stats.scale)}</span>}
      </div>
    </footer>
  );
}
