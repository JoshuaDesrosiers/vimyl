/**
 * What a recovery draft is, and a store that loads the IndexedDB code only when a draft is first read or written (it is not
 * needed for the first frame). See `idb.ts`.
 */
import type { FileContent, ProjectFiles } from "./files";

/** A saved copy of an unsaved project. */
export interface Draft {
  key: string;
  name: string;
  /** `Date.now()` when written. */
  savedAt: number;
  files: [string, FileContent][];
}

/** Where drafts live. */
export interface DraftStore {
  put(draft: Draft): Promise<void>;
  get(key: string): Promise<Draft | null>;
  delete(key: string): Promise<void>;
  list(): Promise<Draft[]>;
}

/** Makes a draft of the files. */
export function makeDraft(name: string, files: ProjectFiles, savedAt: number): Draft {
  return { key: name, name, savedAt, files: [...files] };
}

/** The files of a draft. */
export function draftFiles(draft: Draft): ProjectFiles {
  return new Map(draft.files);
}

/**
 * The best draft store of the environment (IndexedDB, else memory), with its code loaded on first use.
 *
 * @example
 * const store = lazyDraftStore(window);
 */
export function lazyDraftStore(w: { indexedDB?: IDBFactory }): DraftStore {
  let real: Promise<DraftStore> | null = null;
  const store = (): Promise<DraftStore> => (real ??= import("./idb").then((m) => m.createDraftStore(w)));
  return {
    put: (draft) => store().then((s) => s.put(draft)),
    get: (key) => store().then((s) => s.get(key)),
    delete: (key) => store().then((s) => s.delete(key)),
    list: () => store().then((s) => s.list()),
  };
}
