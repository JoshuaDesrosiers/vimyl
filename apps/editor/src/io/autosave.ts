/**
 * The recovery autosaver: every `intervalMs` (2 s) while the project has unsaved changes, write a draft of it.
 * Saving the project (or discarding the changes) deletes the draft. Timers and the clock are injected so tests drive time.
 */
import type { ProjectFiles } from "./files";
import { makeDraft, type Draft, type DraftStore } from "./draft";

/** What the autosaver watches. */
export interface AutosaveSource {
  name(): string;
  dirty(): boolean;
  /** Changes whenever the project changes. */
  revision(): number;
  snapshot(): ProjectFiles;
}

/** Timer functions (the browser's by default). */
export interface Timers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

/** The recovery interval required by the spec. */
export const AUTOSAVE_INTERVAL_MS = 2000;

/**
 * Writes drafts of a changing project.
 *
 * @example
 * const saver = new Autosaver(source, store);
 * saver.start();
 */
export class Autosaver {
  private handle: unknown = null;
  private lastRevision = -1;
  private hasDraft = false;
  private busy: Promise<void> | null = null;
  /** Called with the failure when a draft could not be written (a full disk). */
  onError: ((e: unknown) => void) | null = null;
  /** Number of drafts written, for tests and the status bar. */
  writes = 0;

  constructor(
    private readonly source: AutosaveSource,
    private readonly store: DraftStore,
    private readonly timers: Timers = { setInterval: (f, ms) => setInterval(f, ms), clearInterval: (h) => clearInterval(h as number) },
    private readonly intervalMs = AUTOSAVE_INTERVAL_MS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Starts the timer. Starting twice does nothing. */
  start(): void {
    if (this.handle !== null) return;
    this.handle = this.timers.setInterval(() => void this.tick(), this.intervalMs);
  }

  stop(): void {
    if (this.handle === null) return;
    this.timers.clearInterval(this.handle);
    this.handle = null;
  }

  /**
   * One timer step: when the project is dirty and has changed since the last draft, writes a new draft. When it is clean
   * and a draft exists, deletes it. Returns true when a draft was written.
   */
  async tick(): Promise<boolean> {
    if (this.busy !== null) return false;
    const clean = !this.source.dirty();
    const rev = this.source.revision();
    if (clean) {
      // Only a draft this session wrote is deleted: one left by an earlier session waits for the user to restore or dismiss it.
      if (this.hasDraft) await this.discard();
      return false;
    }
    if (rev === this.lastRevision) return false;
    this.lastRevision = rev;
    const draft = makeDraft(this.source.name(), this.source.snapshot(), this.now());
    let wrote = false;
    this.busy = this.store
      .put(draft)
      .then(() => {
        this.writes++;
        this.hasDraft = true;
        wrote = true;
      })
      .catch((e: unknown) => {
        this.lastRevision = -1;
        this.onError?.(e);
      })
      .finally(() => {
        this.busy = null;
      });
    await this.busy;
    return wrote;
  }

  /** Deletes the draft of this project (it was saved, or the user threw the changes away). */
  async discard(): Promise<void> {
    this.hasDraft = false;
    this.lastRevision = -1;
    try {
      await this.store.delete(this.source.name());
    } catch (e) {
      this.onError?.(e);
    }
  }
}

/** The drafts left behind by earlier sessions, newest first. */
export async function findDrafts(store: DraftStore): Promise<Draft[]> {
  return (await store.list()).sort((a, b) => b.savedAt - a.savedAt);
}
