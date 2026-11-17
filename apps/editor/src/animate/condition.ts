/**
 * The condition editor's brains: live validation of a `when` expression and completion over the file's view model paths.
 *
 * Validation is the real thing. The text is parsed by `@griddle/lang` (as the condition of a one-line machine, so the parser's own
 * messages and columns are used), and then the whole file with the new condition in place is printed, parsed and validated, so the
 * messages are the validator's (unknown path, wrong type, a trigger read in a condition, a node that does not exist). Nothing is
 * evaluated by a second, hand-made checker that could disagree.
 */
import { NODE_INPUTS, parse, print, validate, type Diagnostic, type Expr, type FileNode, type MachineNode, type SchemaRegistry, type TransitionTrigger } from "@griddle/lang";
import { rootsOf, walk, type Owner } from "../model/tree";
import { updateTransition } from "./machine-model";

/** One thing wrong with a condition. `col` is 1-based in the text the user typed, when the parser knows where. */
export interface ConditionProblem {
  severity: "error" | "warning";
  message: string;
  hint?: string;
  col: number | null;
}

/** The result of parsing the text of a condition. */
export interface ParsedCondition {
  expr: Expr | null;
  problems: ConditionProblem[];
}

/** The line a condition sits on in the scaffold below (1-based), and the column its text starts at. */
const LINE = 5;
const PREFIX = "  a -> a when ";
const HEAD = `griddle 1\nmachine X {\n  initial a\n  state a { }\n${PREFIX}`;

/**
 * Parses the text of a `when` expression. Syntax problems come back with the column in `text` (1-based). An empty text is a problem.
 *
 * @example
 * parseCondition("Player.hp < 25 and ").problems[0]!.message; // the parser's "expected an expression"
 */
export function parseCondition(text: string): ParsedCondition {
  const flat = text.replace(/[\r\n]+/g, " ");
  const { file, diagnostics } = parse(`${HEAD}${flat}\n}\n`);
  const problems: ConditionProblem[] = [];
  for (const d of diagnostics) {
    const onLine = d.span.line === LINE;
    // A problem past the end of the text (a missing operand) is reported on the closing line: say it is at the end.
    const col = onLine ? Math.max(1, d.span.col - PREFIX.length) : d.span.line > LINE ? flat.length + 1 : null;
    const p: ConditionProblem = { severity: d.severity, message: d.message, col };
    if (d.hint !== undefined) p.hint = d.hint;
    problems.push(p);
  }
  // Nothing typed: the parser would say it found the scaffold's closing brace, which means nothing to the user.
  if (flat.trim() === "") problems.splice(0, problems.length, { severity: "error", message: "write a condition, for example Player.hp < 25", col: 1 });
  const m = file.decls.find((d): d is MachineNode => d.kind === "machine");
  const t = m?.transitions[0];
  const expr = t !== undefined && t.trigger.kind === "when" && problems.every((p) => p.severity !== "error") ? t.trigger.expr : null;
  return { expr, problems };
}

/**
 * Checks a trigger in place: the machine's transition `index` is given `trigger`, the file is printed, parsed and validated, and the
 * diagnostics that belong to that transition's line come back. An empty list means the trigger is fine there.
 *
 * @example
 * const problems = checkTrigger(file, registry, "Hud_Logic", 1, { kind: "when", expr });
 */
export function checkTrigger(file: FileNode, registry: SchemaRegistry, machine: string, index: number, trigger: TransitionTrigger): ConditionProblem[] {
  const at = file.decls.findIndex((d) => d.kind === "machine" && d.name === machine);
  const decl = file.decls[at];
  if (decl === undefined || decl.kind !== "machine") return [];
  const next = updateTransition(decl, index, { trigger });
  const decls = file.decls.slice();
  decls[at] = next;
  const text = print({ ...file, decls }, registry);
  const back = parse(text);
  const m = back.file.decls.find((d): d is MachineNode => d.kind === "machine" && d.name === machine);
  const t = m?.transitions[index];
  if (t === undefined) return [];
  const line = t.span.line;
  const found: Diagnostic[] = [...back.diagnostics, ...validate(back.file, registry)].filter((d) => d.span.line === line);
  return found.map((d) => {
    const p: ConditionProblem = { severity: d.severity, message: d.message, col: null };
    if (d.hint !== undefined) p.hint = d.hint;
    return p;
  });
}

/** One suggestion of the completion list. */
export interface Completion {
  /** The text shown. */
  label: string;
  /** A short description for the list: the type, or what it is. */
  detail: string;
  /** What replaces the word at the caret. */
  insert: string;
}

/** The completions at a caret: replace `text.slice(from, to)` with the `insert` of a chosen item. */
export interface Completions {
  from: number;
  to: number;
  items: Completion[];
}

const WORD = /[A-Za-z_][A-Za-z0-9_.]*$/;
const KEYWORDS: readonly Completion[] = [
  { label: "and", detail: "keyword", insert: "and " },
  { label: "or", detail: "keyword", insert: "or " },
  { label: "not", detail: "keyword", insert: "not " },
  { label: "true", detail: "keyword", insert: "true" },
  { label: "false", detail: "keyword", insert: "false" },
];

/** Every id of an artboard's nodes (what `id.hovered` can read). */
function artboardNodeIds(file: FileNode): string[] {
  const ids: string[] = [];
  for (const d of file.decls) if (d.kind === "artboard") walk(rootsOf(d as Owner), (n) => void ids.push(n.id));
  return ids;
}

/**
 * The names that can be typed at a caret in a `when` condition: view model properties that can be read (not triggers),
 * `node.hovered` and friends, and the keywords. Matched on what is typed before the caret, case-insensitively.
 *
 * @example
 * completionsAt("Player.h", 8, file).items.map((c) => c.label); // ["Player.hp"]
 */
export function completionsAt(text: string, caret: number, file: FileNode, limit = 8): Completions {
  const before = text.slice(0, caret);
  const m = WORD.exec(before);
  const word = m === null ? "" : m[0];
  const from = caret - word.length;
  const all: Completion[] = [];
  for (const d of file.decls) {
    if (d.kind !== "viewmodel") continue;
    for (const p of d.props) if (p.type !== "trigger") all.push({ label: `${d.name}.${p.name}`, detail: p.type, insert: `${d.name}.${p.name}` });
  }
  for (const id of artboardNodeIds(file)) for (const input of NODE_INPUTS) all.push({ label: `${id}.${input}`, detail: "node input", insert: `${id}.${input}` });
  all.push(...KEYWORDS);
  const q = word.toLowerCase();
  const hits = all.filter((c) => c.label.toLowerCase().startsWith(q) && c.label !== word);
  // With nothing typed after an operand, keywords are the useful ones; with a word, paths first.
  hits.sort((a, b) => Number(a.detail === "keyword") - Number(b.detail === "keyword") || a.label.localeCompare(b.label));
  return { from, to: caret, items: hits.slice(0, limit) };
}

/** Every trigger property of every view model, as `Player.isHurt`: what an `on` transition can listen to. */
export function triggerPaths(file: FileNode): string[] {
  const out: string[] = [];
  for (const d of file.decls) if (d.kind === "viewmodel") for (const p of d.props) if (p.type === "trigger") out.push(`${d.name}.${p.name}`);
  return out;
}
