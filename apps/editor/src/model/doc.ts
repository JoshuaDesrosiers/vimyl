/**
 * One open `.grd` document: the parsed AST in a signal, its command stack, and its diagnostics.
 *
 * The AST is the source of truth. Edits go through `run()` (typed operations on the command stack); nothing else writes
 * the `file` signal. Saving prints canonical text; a document that was never changed keeps its original text byte for byte.
 */
import { batch, computed, signal, type ReadonlySignal } from "@preact/signals-react";
import { hasErrors, parse, print, validate, type Diagnostic, type FileNode, type SchemaRegistry } from "@griddle/lang";
import { CommandStack, type Change, type RunOptions } from "../commands/stack";
import type { Op } from "./ops";

/**
 * A `.grd` document.
 *
 * @example
 * const doc = Doc.open("hud.grd", text, () => registry);
 * doc.run("Move ghost", [{ t: "setProp", node, key: "at", value }]);
 * doc.text(); // canonical source
 */
export class Doc {
  /** The current AST. Replaced (never mutated) by every change. */
  readonly file = signal<FileNode>(null as unknown as FileNode);
  readonly history: CommandStack;
  /** Syntax diagnostics from opening the file. */
  readonly syntax: readonly Diagnostic[];
  /** True when the file did not parse: it cannot be edited (the source would be lost), only viewed and fixed in Code mode. */
  readonly readOnly: boolean;
  /** Semantic diagnostics of the current AST. Recomputed (lazily, when read) after each change. */
  readonly problems: ReadonlySignal<readonly Diagnostic[]>;
  readonly dirty: ReadonlySignal<boolean>;
  /** Increments with every change, so listeners that do not need the AST can compare numbers. */
  readonly revision = signal(0);
  private original: string;

  private constructor(
    readonly path: string,
    text: string,
    file: FileNode,
    syntax: readonly Diagnostic[],
    private readonly registry: () => SchemaRegistry,
  ) {
    this.original = text;
    this.syntax = syntax;
    this.readOnly = hasErrors([...syntax]);
    this.file.value = file;
    this.history = new CommandStack({
      get: () => this.file.peek(),
      set: (f) =>
        batch(() => {
          this.file.value = f;
          this.revision.value = this.revision.peek() + 1;
        }),
      context: () => ({ registry: this.registry() }),
    });
    this.dirty = this.history.dirty;
    this.problems = computed(() => (this.readOnly ? this.syntax : [...this.syntax, ...validate(this.file.value, this.registry())]));
  }

  /** Parses `text` and opens it. Syntax errors do not throw: they are in `syntax` and make the document read-only. */
  static open(path: string, text: string, registry: () => SchemaRegistry): Doc {
    const { file, diagnostics } = parse(text);
    return new Doc(path, text, file, diagnostics, registry);
  }

  /** The file name without its folder. */
  get name(): string {
    return this.path.slice(this.path.lastIndexOf("/") + 1);
  }

  /**
   * Applies `ops` as one undoable command. Returns false when the document is read-only or no operation applied.
   */
  run(label: string, ops: readonly Op[], options?: RunOptions): boolean {
    if (this.readOnly) return false;
    return this.history.run(label, ops, options);
  }

  undo(): string | null {
    return this.readOnly ? null : this.history.undo();
  }

  redo(): string | null {
    return this.readOnly ? null : this.history.redo();
  }

  /** Calls `fn` after every change (do, undo, redo). */
  onChange(fn: (c: Change) => void): () => void {
    return this.history.onChange(fn);
  }

  /** The text to save: the original bytes while nothing changed, canonical printer output once something has. */
  text(): string {
    return this.dirty.peek() ? print(this.file.peek(), this.registry()) : this.original;
  }

  /** Records that `text` was written to disk: the document is clean again. */
  markSaved(text: string = this.text()): void {
    this.original = text;
    this.history.markClean();
  }
}
