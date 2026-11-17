/**
 * Text and visual editing of one `.grd` file, kept in step (spec `editor-scripts`, R1.3).
 *
 * - Text to visual: a change of the source is parsed after a pause (150 ms). When it parses, the AST replaces the document's as one
 *   undoable command (`restoreFile`: the text was edited as a whole, so the whole AST is the unit) and the scene follows. When it
 *   does not, the errors are shown inline and the last valid scene stays live.
 * - Visual to text: when something else changes the document (an inspector edit, undo, a drag on the stage), the editor shows the
 *   canonical text again, as the smallest edit that turns the text on screen into it, so the cursor stays where it is.
 *
 * Nothing here knows about CodeMirror: the view hands text in and takes edits out, so the whole loop is tested without a browser.
 */
import { signal } from "@preact/signals-react";
import { hasErrors, parse, stripSpans, type Diagnostic, type FileNode } from "@griddle/lang";
import type { Doc } from "../model/doc";
import type { Project } from "../model/project";

/** The text change that turns `from` into `to`: the middle that differs, after the common start and end. `null` when equal. */
export function minimalEdit(from: string, to: string): { from: number; to: number; insert: string } | null {
  if (from === to) return null;
  const max = Math.min(from.length, to.length);
  let start = 0;
  while (start < max && from.charCodeAt(start) === to.charCodeAt(start)) start++;
  let endA = from.length;
  let endB = to.length;
  while (endA > start && endB > start && from.charCodeAt(endA - 1) === to.charCodeAt(endB - 1)) {
    endA--;
    endB--;
  }
  return { from: start, to: endA, insert: to.slice(start, endB) };
}

/** Line breaks as the editor keeps them: `\n`. */
export const normalizeBreaks = (text: string): string => text.replace(/\r\n?/g, "\n");

/** What parsing a source text gave. */
export type SourceParse = { ok: true; file: FileNode; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[] };

/**
 * Parses source text. `ok` is false when there are syntax errors (the file is then not trusted); warnings do not count.
 *
 * @example
 * const r = parseSource(editorText);
 * if (r.ok) doc.run("Edit source", [{ t: "restoreFile", file: r.file }]);
 */
export function parseSource(text: string): SourceParse {
  const { file, diagnostics } = parse(text);
  return hasErrors(diagnostics) ? { ok: false, diagnostics } : { ok: true, file, diagnostics };
}

/** Whether two files are the same apart from where things are in the text. */
export function sameFile(a: FileNode, b: FileNode): boolean {
  return JSON.stringify(stripSpans(a)) === JSON.stringify(stripSpans(b));
}

/** The pause between the last keystroke and the parse, in milliseconds (R1.3). */
export const PARSE_DELAY_MS = 150;

/** How the sync waits: the page's timers, or a test's fake. */
export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const REAL: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as number) };

/**
 * The link between the text of one document and its AST.
 *
 * @example
 * const sync = new SourceSync(project, "hud.grd");
 * sync.edit(textFromEditor);                 // debounced: parses, then edits the document
 * sync.onVisualChange((text) => show(text)); // the document changed some other way
 */
export class SourceSync {
  /** The syntax errors of the text last given that did not parse. Empty while the text is valid. */
  readonly problems = signal<readonly Diagnostic[]>([]);
  /** True from an edit until its parse has run. */
  readonly pending = signal(false);
  private timer: unknown = null;
  private latest = "";
  private applying = false;

  constructor(
    private readonly project: Project,
    readonly path: string,
    private readonly timers: Timers = REAL,
    private readonly delay = PARSE_DELAY_MS,
  ) {}

  /** The document, or `null` when it has been closed. */
  private get doc(): Doc | null {
    return this.project.doc(this.path);
  }

  /** The text the editor should show for the document now. */
  text(): string {
    return normalizeBreaks(this.doc?.text() ?? "");
  }

  /** The user changed the text. The parse runs after the pause; a newer edit replaces a waiting one. */
  edit(text: string): void {
    this.latest = text;
    this.pending.value = true;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.commit();
    }, this.delay);
  }

  /** Parses the latest text now (a save, a switch of tab, leaving Code mode). */
  flush(): void {
    if (this.timer === null) return;
    this.timers.clear(this.timer);
    this.timer = null;
    this.commit();
  }

  private commit(): void {
    this.pending.value = false;
    const text = this.latest;
    const r = parseSource(text);
    this.problems.value = r.ok ? r.diagnostics.filter((d) => d.severity !== "error") : r.diagnostics;
    if (!r.ok) return;
    const doc = this.doc;
    if (doc === null) return;
    this.applying = true;
    try {
      if (doc.readOnly) {
        // The file did not parse when it was opened, so it had no AST to edit. Now it does: open it again from this text.
        this.project.reopen(this.path, text);
      } else if (!sameFile(doc.file.peek(), r.file)) {
        doc.run("Edit source", [{ t: "restoreFile", file: r.file }], { coalesce: `source:${this.path}` });
      }
    } finally {
      this.applying = false;
    }
  }

  /**
   * Calls `fn` with the document's text when the document changes for any reason other than this sync's own edits.
   * Returns a function that stops listening.
   */
  onVisualChange(fn: (text: string) => void): () => void {
    let off: (() => void) | null = null;
    const attach = (): void => {
      off?.();
      off = this.doc?.onChange(() => {
        if (!this.applying) fn(this.text());
      }) ?? null;
    };
    attach();
    return () => off?.();
  }

  /** Forgets a waiting parse (the editor closed). */
  dispose(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }
}
