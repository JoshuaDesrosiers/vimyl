/**
 * The command stack: Ctrl+Z / Ctrl+Shift+Z over typed operations.
 *
 * A command is one user-visible step: a list of operations with the inverse operations that undo it. A paint
 * stroke is one command (its `paintPixels` operation holds every texel of the stroke). Edits of the same field that
 * come in quick succession, or inside a scrub gesture, are coalesced into one command, so dragging a number
 * input is one undo step.
 */
import { computed, signal, type ReadonlySignal } from "@preact/signals-react";
import type { FileNode } from "@griddle/lang";
import { applyOps, type Op, type OpContext } from "../model/ops";

/** Where the stack reads and writes the document. */
export interface FileHost {
  get(): FileNode;
  set(file: FileNode): void;
  context(): OpContext;
}

/** One undo step. */
export interface Command {
  label: string;
  /** Operations that were applied, in order. */
  ops: Op[];
  /** Operations that undo them, in the order to apply. */
  inverse: Op[];
  /** Coalescing key, or `null`. */
  key: string | null;
  time: number;
}

/** How a change reached the document. */
export type ChangeSource = "do" | "undo" | "redo";

/** Reported to listeners after every change: the stage turns these operations into runtime patches. */
export interface Change {
  source: ChangeSource;
  /** The operations that were applied to the document by this change (for undo these are the inverses). */
  ops: readonly Op[];
  label: string;
}

/** Options of {@link CommandStack.run}. */
export interface RunOptions {
  /** Commands with the same key made within `window` ms of each other (or inside a gesture) merge into one. */
  coalesce?: string;
}

/**
 * Undo and redo for one document.
 *
 * @example
 * const stack = new CommandStack(host);
 * stack.run("Move ghost", [{ t: "setProp", node, key: "at", value }]);
 * stack.undo();
 */
export class CommandStack {
  private undoList: Command[] = [];
  private redoList: Command[] = [];
  private readonly version = signal(0);
  private cleanTop: Command | null = null;
  private gestureKey: string | null = null;
  private listeners: ((c: Change) => void)[] = [];
  /**
   * Rewrites the operations of every new command before they are applied (auto-key turns a property edit into keys). Undo and redo
   * apply the recorded operations as they are and never go through it.
   */
  rewrite: ((ops: readonly Op[]) => readonly Op[]) | null = null;

  /** True when `undo()` would do something. */
  readonly canUndo: ReadonlySignal<boolean> = computed(() => (this.version.value, this.undoList.length > 0));
  /** True when `redo()` would do something. */
  readonly canRedo: ReadonlySignal<boolean> = computed(() => (this.version.value, this.redoList.length > 0));
  /** Label of the command `undo()` would undo, or an empty string. */
  readonly undoLabel: ReadonlySignal<string> = computed(() => (this.version.value, this.undoList[this.undoList.length - 1]?.label ?? ""));
  readonly redoLabel: ReadonlySignal<string> = computed(() => (this.version.value, this.redoList[this.redoList.length - 1]?.label ?? ""));
  /** True when the document differs from the last `markClean()` (or from the load, when it was never called). */
  readonly dirty: ReadonlySignal<boolean> = computed(() => (this.version.value, (this.undoList[this.undoList.length - 1] ?? null) !== this.cleanTop));

  constructor(
    private readonly host: FileHost,
    private readonly clock: () => number = () => Date.now(),
    /** Milliseconds within which edits of the same key merge. */
    private readonly window = 400,
    /** Most steps kept. */
    private readonly limit = 500,
  ) {}

  /** Calls `fn` after every change. Returns the function that removes it. */
  onChange(fn: (c: Change) => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  private emit(c: Change): void {
    for (const l of this.listeners.slice()) l(c);
  }

  private bump(): void {
    this.version.value = this.version.peek() + 1;
  }

  /**
   * Applies `ops` as one command. Operations that do not apply are skipped; returns `false` (and records nothing) when none did.
   * A new command clears the redo list.
   */
  run(label: string, ops: readonly Op[], options: RunOptions = {}): boolean {
    const r = applyOps(this.host.get(), this.rewrite === null ? ops : this.rewrite(ops), this.host.context());
    if (r === null) return false;
    this.host.set(r.file);
    const key = options.coalesce ?? null;
    const now = this.clock();
    const top = this.undoList[this.undoList.length - 1];
    const merge = key !== null && top !== undefined && top.key === key && top !== this.cleanTop && (this.gestureKey === key || now - top.time <= this.window) && this.redoList.length === 0;
    if (merge && top !== undefined) {
      // Keep the first step's inverse (it restores the state before the whole gesture); the later inverse is dropped.
      top.ops = top.ops.concat(r.applied);
      top.inverse = r.inverse.concat(top.inverse);
      top.time = now;
    } else {
      this.undoList.push({ label, ops: r.applied, inverse: r.inverse, key, time: now });
      if (this.undoList.length > this.limit) this.undoList.shift();
    }
    this.redoList = [];
    this.bump();
    this.emit({ source: "do", ops: r.applied, label });
    return true;
  }

  /** Starts a gesture: edits with this key coalesce until `endGesture()`, however long they take (a drag). */
  beginGesture(key: string): void {
    this.gestureKey = key;
  }

  /** Ends the gesture; the next edit starts a new command. */
  endGesture(): void {
    this.gestureKey = null;
    const top = this.undoList[this.undoList.length - 1];
    if (top !== undefined) top.time = -Infinity;
  }

  /** Undoes the last command. Returns its label, or `null` when there is nothing to undo. */
  undo(): string | null {
    const c = this.undoList.pop();
    if (c === undefined) return null;
    const r = applyOps(this.host.get(), c.inverse, this.host.context());
    if (r !== null) this.host.set(r.file);
    this.redoList.push(c);
    this.bump();
    this.emit({ source: "undo", ops: r === null ? [] : r.applied, label: c.label });
    return c.label;
  }

  /** Redoes the last undone command. Returns its label, or `null`. */
  redo(): string | null {
    const c = this.redoList.pop();
    if (c === undefined) return null;
    const r = applyOps(this.host.get(), c.ops, this.host.context());
    if (r !== null) this.host.set(r.file);
    this.undoList.push(c);
    this.bump();
    this.emit({ source: "redo", ops: r === null ? [] : r.applied, label: c.label });
    return c.label;
  }

  /**
   * Undoes commands until only `depth` remain, and forgets the redo list: they cannot be redone. The document is then exactly
   * what it was when the stack had `depth` commands. Used to throw away what was edited while the scene played.
   */
  rewindTo(depth: number): number {
    let n = 0;
    while (this.undoList.length > depth) {
      const c = this.undoList.pop()!;
      const r = applyOps(this.host.get(), c.inverse, this.host.context());
      if (r !== null) {
        this.host.set(r.file);
        this.emit({ source: "undo", ops: r.applied, label: c.label });
      }
      n++;
    }
    this.redoList = [];
    this.gestureKey = null;
    this.bump();
    return n;
  }

  /** Marks the current state as saved: `dirty` is false until something changes. */
  markClean(): void {
    this.cleanTop = this.undoList[this.undoList.length - 1] ?? null;
    this.bump();
  }

  /** Forgets all history (a file was reloaded). The current state counts as clean. */
  clear(): void {
    this.undoList = [];
    this.redoList = [];
    this.cleanTop = null;
    this.gestureKey = null;
    this.bump();
  }

  /** Number of undo steps. */
  get depth(): number {
    return this.undoList.length;
  }
}
