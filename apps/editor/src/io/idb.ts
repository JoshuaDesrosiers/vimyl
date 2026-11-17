/**
 * Recovery drafts in IndexedDB. A draft is the whole project as text and bytes, keyed by project name, written
 * every 2 s while there are unsaved changes (`autosave.ts`) and deleted when the project is saved.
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

/** Drafts kept in memory only: the fallback when IndexedDB is unavailable (some private modes, embedded contexts). */
export class MemoryDraftStore implements DraftStore {
  private readonly drafts = new Map<string, Draft>();
  async put(d: Draft): Promise<void> {
    this.drafts.set(d.key, d);
  }
  async get(key: string): Promise<Draft | null> {
    return this.drafts.get(key) ?? null;
  }
  async delete(key: string): Promise<void> {
    this.drafts.delete(key);
  }
  async list(): Promise<Draft[]> {
    return [...this.drafts.values()];
  }
}

const STORE = "drafts";

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IndexedDB request failed"));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/**
 * Drafts in an IndexedDB database. Opening is lazy: nothing touches IndexedDB until the first call.
 *
 * @example
 * const store = new IdbDraftStore(indexedDB);
 * await store.put(makeDraft("hud", files, Date.now()));
 */
export class IdbDraftStore implements DraftStore {
  private db: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly factory: IDBFactory,
    private readonly dbName = "griddle-editor",
  ) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = this.factory.open(this.dbName, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "key" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error("cannot open IndexedDB"));
      r.onblocked = () => reject(new Error("IndexedDB is blocked by another tab"));
    });
    return this.db;
  }

  async put(d: Draft): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(d);
    await done(tx);
  }

  async get(key: string): Promise<Draft | null> {
    const db = await this.open();
    const r = await request(db.transaction(STORE, "readonly").objectStore(STORE).get(key));
    return (r as Draft | undefined) ?? null;
  }

  async delete(key: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    await done(tx);
  }

  async list(): Promise<Draft[]> {
    const db = await this.open();
    return (await request(db.transaction(STORE, "readonly").objectStore(STORE).getAll())) as Draft[];
  }
}

/** The best store this environment offers: IndexedDB when present, memory otherwise. */
export function createDraftStore(w: { indexedDB?: IDBFactory } = globalThis as { indexedDB?: IDBFactory }): DraftStore {
  return w.indexedDB === undefined || w.indexedDB === null ? new MemoryDraftStore() : new IdbDraftStore(w.indexedDB);
}
