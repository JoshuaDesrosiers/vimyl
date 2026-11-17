import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";
import { jumpTarget, type Problem } from "./problems";

const GLYPH = { error: "!", warning: "~", info: "i" } as const;
const SOURCE = { grd: ".grd", script: "script", types: "types", runtime: "runtime" } as const;

/**
 * The Problems panel (R2.5): every error and warning of the project in one list, each with where it is. Choosing one opens the file
 * and puts the cursor there. The severity is a word and a glyph as well as a color.
 */
export function ProblemsPanel({ problems }: { problems: readonly Problem[] }) {
  const editor = useEditor();
  const errors = problems.filter((p) => p.severity === "error").length;
  const warnings = problems.filter((p) => p.severity === "warning").length;
  const open = useSignalValue(editor.problemsOpen);
  return (
    <section className="problems" aria-label="Problems">
      <button type="button" className="problems-h" aria-expanded={open} aria-controls="problems-list" onClick={() => (editor.problemsOpen.value = !open)}>
        <span className="px">Problems</span>
        <span className={errors > 0 ? "err" : "dim"}>{errors} {errors === 1 ? "error" : "errors"}</span>
        <span className="dim">{warnings} {warnings === 1 ? "warning" : "warnings"}</span>
      </button>
      {open ? (
        problems.length === 0 ? (
          <p id="problems-list" className="dim" style={{ padding: "4px 12px", margin: 0 }}>No problems.</p>
        ) : (
          <ul id="problems-list" className="problems-list">
            {problems.map((p) => {
              const to = jumpTarget(p);
              return (
                <li key={p.id}>
                  <button type="button" className="problem" disabled={to === null} onClick={() => to !== null && editor.gotoSource(to.path, to.line, to.col)}>
                    <span className={`sev ${p.severity}`}>
                      <span aria-hidden="true">{GLYPH[p.severity]}</span> {p.severity}
                    </span>
                    <span className="msg">{p.message}</span>
                    <span className="dim where">
                      {SOURCE[p.source]}
                      {p.path !== null ? ` ${p.path}${p.line !== null ? `:${p.line}${p.col !== null ? `:${p.col}` : ""}` : ""}` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : null}
    </section>
  );
}
