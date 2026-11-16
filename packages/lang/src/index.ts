/**
 * @griddle/lang — Griddle Markup (.grd) language.
 *
 * Implementation is driven by `.kiro/specs/grd-language/tasks.md`.
 * See `.kiro/specs/grd-language/design.md` for the grammar and AST.
 */

/** Current supported `.grd` format version. */
export const GRD_VERSION = 1;

/** Position of a node or diagnostic in source (1-based line/col). */
export interface Span {
  line: number;
  col: number;
  len: number;
}

/** A parser or validator message. Errors are values, never thrown. */
export interface Diagnostic {
  severity: "error" | "warning";
  message: string;
  span: Span;
  hint?: string;
}

// TODO(spec task 1): full AST types — see design.md "AST (TypeScript)".
// TODO(spec tasks 2–6): lex, parse, validate, print, evaluate.
