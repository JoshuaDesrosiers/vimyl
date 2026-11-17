/**
 * `.grd` diagnostics for the code editor: the parser's and the validator's, as ranges of the text.
 */
import type { Diagnostic as CmDiagnostic } from "@codemirror/lint";
import { parse, validate, type Diagnostic, type SchemaRegistry } from "@griddle/lang";

/** The offset of a 1-based line and column, clamped into the text. */
export function offsetOf(lineStarts: readonly number[], length: number, line: number, col: number): number {
  const start = lineStarts[Math.min(Math.max(line, 1), lineStarts.length) - 1] ?? 0;
  return Math.min(length, start + Math.max(col, 1) - 1);
}

/** The start offset of every line. */
export function lineStartsOf(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) out.push(i + 1);
  return out;
}

/**
 * The diagnostics of a source text. Syntax errors come alone when there are any (the validator needs a good tree); otherwise the
 * validator's errors and warnings.
 *
 * @example
 * grdDiagnostics(text, registry).map((d) => d.message);
 */
export function grdDiagnostics(text: string, registry: SchemaRegistry): CmDiagnostic[] {
  const normalized = text.replace(/\r\n?/g, "\n");
  const { file, diagnostics } = parse(normalized);
  const all: Diagnostic[] = diagnostics.some((d) => d.severity === "error") ? diagnostics : [...diagnostics, ...validate(file, registry)];
  const starts = lineStartsOf(normalized);
  return all.map((d) => {
    const from = offsetOf(starts, normalized.length, d.span.line, d.span.col);
    const to = Math.max(from + 1, Math.min(normalized.length, from + Math.max(d.span.len, 1)));
    return {
      from: Math.min(from, Math.max(0, normalized.length - 1)),
      to: Math.min(normalized.length, to),
      severity: d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info",
      message: d.hint === undefined ? d.message : `${d.message} (${d.hint})`,
      source: d.code,
    };
  });
}
