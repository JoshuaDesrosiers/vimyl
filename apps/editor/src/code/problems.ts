/**
 * The Problems panel's model (spec `editor-scripts`, R2.5): everything that is wrong with the project in one list, each with the
 * file, line and column to jump to.
 *
 * - `.grd`: syntax errors of the text being edited, and the validator's errors and warnings of the document.
 * - scripts: compile errors (with the position the compiler gives), schema extraction errors, and type errors.
 * - runtime: errors the running scene reports, mapped back to the TypeScript through the source maps.
 */
import type { Diagnostic } from "@griddle/lang";
import type { WireDiagnostic } from "../play/protocol";
import { locateMessage } from "./script-pipeline";
import type { TsDiagnostic } from "./ts/ts-service";

/** One entry of the list. */
export interface Problem {
  /** Stable for the same problem, so the list does not flicker. */
  id: string;
  severity: "error" | "warning" | "info";
  /** What found it: `grd`, `script` (compile and load), `types`, `runtime`. */
  source: "grd" | "script" | "types" | "runtime";
  message: string;
  /** The file, or `null` when it belongs to no file. */
  path: string | null;
  line: number | null;
  col: number | null;
}

/** Where each kind of problem comes from. */
export interface ProblemInputs {
  /** `.grd` diagnostics by file path. */
  grd: ReadonlyMap<string, readonly Diagnostic[]>;
  /** Diagnostics of the script pipeline (compile, load). */
  scripts: readonly WireDiagnostic[];
  /** Type errors by script path, with offsets (`lineOf` turns them into lines). */
  types: ReadonlyMap<string, { text: string; diagnostics: readonly TsDiagnostic[] }>;
  /** What the running scene reported. */
  runtime: readonly WireDiagnostic[];
}

/** The 1-based line and column of an offset of `text`. */
export function lineCol(text: string, offset: number): { line: number; col: number } {
  let line = 1;
  let start = 0;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      start = i + 1;
    }
  }
  return { line, col: end - start + 1 };
}

const RANK = { error: 0, warning: 1, info: 2 } as const;

/**
 * Every problem, errors first, then by file and position.
 *
 * @example
 * problemsOf({ grd, scripts: pipeline.problems.value, types, runtime: play.diagnostics.value });
 */
export function problemsOf(input: ProblemInputs): Problem[] {
  const out: Problem[] = [];
  const seen = new Set<string>();
  const add = (p: Omit<Problem, "id">): void => {
    const id = `${p.source}|${p.path ?? ""}|${p.line ?? 0}|${p.col ?? 0}|${p.message}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, ...p });
  };
  for (const [path, list] of input.grd) {
    for (const d of list) add({ severity: d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info", source: "grd", message: d.hint === undefined ? d.message : `${d.message} (${d.hint})`, path, line: d.span.line, col: d.span.col });
  }
  for (const d of input.scripts) {
    const at = locateMessage(d.message);
    add({
      severity: d.severity,
      source: "script",
      message: at === null ? d.message : at.text,
      path: at?.path ?? d.where ?? null,
      line: at?.line ?? null,
      col: at?.col ?? null,
    });
  }
  for (const [path, t] of input.types) {
    for (const d of t.diagnostics) {
      const p = lineCol(t.text, d.from);
      add({ severity: d.severity, source: "types", message: d.message, path, line: p.line, col: p.col });
    }
  }
  for (const d of input.runtime) {
    if (d.severity === "info") continue;
    add({ severity: d.severity, source: "runtime", message: d.message, path: d.path ?? null, line: d.line ?? null, col: d.col ?? null });
  }
  return out.sort((a, b) => RANK[a.severity] - RANK[b.severity] || (a.path ?? "").localeCompare(b.path ?? "") || (a.line ?? 0) - (b.line ?? 0) || (a.col ?? 0) - (b.col ?? 0));
}

/** The line a click on a problem should reveal: the position, or the first line when it has none. */
export function jumpTarget(p: Problem): { path: string; line: number; col: number } | null {
  return p.path === null ? null : { path: p.path, line: Math.max(1, p.line ?? 1), col: Math.max(1, p.col ?? 1) };
}
