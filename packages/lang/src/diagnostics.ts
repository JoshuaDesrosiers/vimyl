/**
 * Diagnostics: the only way `@griddle/lang` reports problems.
 *
 * Errors in `.grd` sources are values, never exceptions. Every diagnostic carries a
 * severity, a stable machine-readable `code`, a message, a source span (1-based line
 * and column, plus a length) and an optional hint that suggests a fix.
 */

/** Position of a token or node in the source. `line` and `col` are 1-based; `len` is in UTF-16 code units. */
export interface Span {
  line: number;
  col: number;
  len: number;
}

/** A span that points nowhere. Used for synthesized AST nodes (tests, generated code). */
export const ZERO_SPAN: Span = Object.freeze({ line: 1, col: 1, len: 0 });

/** How serious a diagnostic is. Errors make a file invalid; warnings do not. */
export type Severity = "error" | "warning";

/** A parser or validator message. Errors are values, never thrown. */
export interface Diagnostic {
  severity: Severity;
  /** Stable identifier such as `parse/expected-token`, usable by tools and tests. */
  code: string;
  message: string;
  span: Span;
  /** A suggested fix, when one is known. */
  hint?: string;
}

/**
 * Builds a diagnostic. The optional `hint` is only set when provided, which keeps the
 * object valid under `exactOptionalPropertyTypes`.
 *
 * @example
 * diag("error", "parse/missing-header", "missing header", { line: 1, col: 1, len: 1 }, "start the file with `griddle 1`");
 */
export function diag(severity: Severity, code: string, message: string, span: Span, hint?: string): Diagnostic {
  const d: Diagnostic = { severity, code, message, span };
  if (hint !== undefined) d.hint = hint;
  return d;
}

/** Returns true when any diagnostic in the list is an error. */
export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  for (let i = 0; i < diagnostics.length; i++) {
    if (diagnostics[i]!.severity === "error") return true;
  }
  return false;
}

/**
 * Formats a diagnostic as `line:col severity [code] message (hint)` for logs and CLIs.
 *
 * @example
 * formatDiagnostic(d); // "3:5 error [grd/row-length] row 3 is 11 chars, expected 12"
 */
export function formatDiagnostic(d: Diagnostic): string {
  const base = `${d.span.line}:${d.span.col} ${d.severity} [${d.code}] ${d.message}`;
  return d.hint === undefined ? base : `${base} (${d.hint})`;
}

/** Every diagnostic code the package can emit. A test keeps this list and the test corpus in sync. */
export const DIAGNOSTIC_CODES = [
  // lexer
  "lex/unexpected-char",
  "lex/unterminated-string",
  "lex/bad-escape",
  // parser
  "parse/missing-header",
  "parse/bad-header",
  "parse/expected-token",
  "parse/unexpected-token",
  "parse/unknown-declaration",
  "parse/unknown-node-type",
  "parse/missing-part",
  "parse/bad-palette-entry",
  "parse/bad-template",
  "parse/unclosed-block",
  "parse/artboard-component",
  // validator: file level
  "grd/version",
  "grd/duplicate-name",
  "grd/naming",
  // palettes
  "grd/palette-char-forbidden",
  "grd/palette-char-duplicate",
  // sprites
  "grd/sprite-size",
  "grd/sprite-no-frames",
  "grd/row-length",
  "grd/frame-rows",
  "grd/font-size",
  "grd/font-advance",
  "grd/font-no-glyphs",
  "grd/font-reserved",
  "grd/glyph-char",
  "grd/glyph-duplicate",
  "grd/unknown-font",
  "grd/text-size",
  "grd/char-not-in-palette",
  "grd/unknown-palette",
  "grd/no-palette",
  "grd/sprite-fps",
  // nine-slice
  "grd/nineslice-unknown-sprite",
  "grd/nineslice-margins",
  "grd/nineslice-duplicate",
  "grd/nineslice-missing-rule",
  "grd/nineslice-too-small",
  // view models
  "grd/viewmodel-default-type",
  "grd/viewmodel-range",
  "grd/viewmodel-duplicate-prop",
  "grd/viewmodel-trigger-default",
  // physics settings
  "grd/physics-value",
  "grd/layer-duplicate",
  "grd/layer-count",
  // scripts and components
  "grd/duplicate-script",
  "grd/unknown-component",
  "grd/script-not-imported",
  "grd/unknown-field",
  "grd/duplicate-field",
  "grd/field-type",
  "grd/field-range",
  "grd/field-reference",
  // nodes
  "grd/duplicate-node-id",
  "grd/unknown-sprite",
  "grd/unknown-char",
  "grd/whole-pixels",
  "grd/opacity-range",
  "grd/frame-range",
  "grd/frame-not-allowed",
  "grd/clip-not-allowed",
  "grd/unknown-artboard",
  "grd/unknown-blend",
  "grd/bad-align",
  "grd/bad-size-value",
  // timelines
  "grd/timeline-length",
  "grd/timeline-key-range",
  "grd/timeline-key-order",
  "grd/timeline-unknown-node",
  "grd/timeline-unknown-prop",
  "grd/timeline-value-type",
  // machines
  "grd/machine-initial",
  "grd/machine-unknown-state",
  "grd/machine-duplicate-state",
  "grd/machine-unknown-timeline",
  "grd/machine-unknown-trigger",
  "grd/machine-unreachable",
  // expressions
  "grd/expr-unknown-path",
  "grd/expr-type",
  "grd/expr-trigger",
  "grd/expr-unknown-node",
  "grd/expr-input-context",
  "grd/bind-type",
] as const;

/** Union of all diagnostic codes. */
export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];
