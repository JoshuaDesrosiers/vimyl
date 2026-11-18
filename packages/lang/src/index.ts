/**
 * @griddle/lang: Griddle Markup (.grd) language.
 *
 * Pipeline: `parse(source)` returns an AST and syntax diagnostics, `validate(ast, registry)`
 * returns semantic diagnostics, and `print(ast, registry?)` writes canonical source.
 * Errors are values (`Diagnostic[]`), never exceptions. See `.kiro/specs/grd-language/design.md`.
 *
 * @example
 * import { parse, validate, print, createRegistry, BUILTIN_SCHEMAS } from "@griddle/lang";
 * const { file, diagnostics } = parse(source);
 * const problems = [...diagnostics, ...validate(file, createRegistry(BUILTIN_SCHEMAS))];
 * const text = print(file);
 */

export { GRD_VERSION } from "./version";
export { DIAGNOSTIC_CODES, ZERO_SPAN, diag, formatDiagnostic, hasErrors } from "./diagnostics";
export type { Diagnostic, DiagnosticCode, Severity, Span } from "./diagnostics";
export { ANY_STATE, NODE_INPUTS, NODE_TYPES, stripSpans } from "./ast";
export type * from "./ast";
export { TK, TOKEN_NAMES, lex, lineColAt, tokenText } from "./lexer";
export type { TokenKind, TokenStream } from "./lexer";
export { parse } from "./parser";
export type { ParseResult } from "./parser";
export { animatableProps, BLEND_MODES, BUILTIN_FONT, MAX_TEXT_SIZE, validate } from "./validator";
export type { PropKind } from "./validator";
export { formatNumber, print, printExpr, printValue } from "./printer";
export { applyDefaults, createRegistry, normalizeScriptPath, valuesEqual } from "./schema";
export type { ComponentSchema, FieldSchema, FieldType, SchemaRegistry, SchemaSource } from "./schema";
export { BUILTIN_SCHEMAS } from "./builtin-schemas";
