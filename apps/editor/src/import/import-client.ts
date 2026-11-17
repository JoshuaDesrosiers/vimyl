/**
 * Runs imports in a worker, with a fallback to the main thread.
 *
 * `ImportRunner` is all the editor knows. `WorkerImporter` talks to a module worker (`import.worker.ts`) with one request in flight per
 * id and times out a worker that never answers. When the page cannot make a worker (a locked-down embed, an old webview), imports
 * run inline: slower for a big sheet, but never missing.
 */
import { diag, ZERO_SPAN } from "@griddle/lang";
import { failed, type ImportOutcome, type ImportRequest } from "./types";

/** Runs one import. */
export interface ImportRunner {
  run(request: ImportRequest): Promise<ImportOutcome>;
  /** Releases the worker. */
  dispose(): void;
}

/** What `WorkerImporter` needs of a worker. A real `Worker` satisfies it. */
export interface ImportWorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (e: { data: { id: number; outcome: ImportOutcome } }) => void): void;
  addEventListener(type: "error", listener: (e: { message?: string }) => void): void;
  terminate(): void;
}

/**
 * The runner that does the work on the calling thread. The importer is loaded on first use, so a page that has a worker (or never
 * imports) does not download it with the editor.
 */
export const inlineImporter: ImportRunner = {
  run: (request) => import("./import-core").then((m) => m.importFile(request)),
  dispose: () => undefined,
};

/**
 * A runner over a worker. The worker is made on the first import and again after it failed.
 *
 * @example
 * const importer = new WorkerImporter(() => new Worker(new URL("./import.worker.ts", import.meta.url), { type: "module" }));
 * const out = await importer.run({ name: "ghost.png", bytes, options: { palette: "auto" }, active: null });
 */
export class WorkerImporter implements ImportRunner {
  private worker: ImportWorkerLike | null = null;
  private next = 1;
  private readonly waiting = new Map<number, (o: ImportOutcome) => void>();

  /**
   * @param spawn makes the worker; may throw where workers do not exist.
   * @param timeoutMs how long to wait for an answer before giving up on the worker.
   */
  constructor(
    private readonly spawn: () => ImportWorkerLike,
    private readonly timeoutMs = 60_000,
  ) {}

  private ensure(): ImportWorkerLike | null {
    if (this.worker !== null) return this.worker;
    try {
      const w = this.spawn();
      w.addEventListener("message", (e) => {
        const done = this.waiting.get(e.data.id);
        this.waiting.delete(e.data.id);
        done?.(e.data.outcome);
      });
      w.addEventListener("error", (e) => this.crash(e.message ?? "the import worker stopped"));
      this.worker = w;
    } catch {
      this.worker = null;
    }
    return this.worker;
  }

  /** Answers every waiting import with an error and drops the worker so the next import makes a new one. */
  private crash(message: string): void {
    const pending = [...this.waiting.values()];
    this.waiting.clear();
    this.worker?.terminate();
    this.worker = null;
    for (const done of pending) done(failed([diag("error", "import/worker", message, ZERO_SPAN, "try the import again")]));
  }

  run(request: ImportRequest): Promise<ImportOutcome> {
    const worker = this.ensure();
    if (worker === null) return inlineImporter.run(request);
    const id = this.next++;
    return new Promise<ImportOutcome>((resolve) => {
      const timer = setTimeout(() => this.crash("the import took too long and was stopped"), this.timeoutMs);
      this.waiting.set(id, (o) => {
        clearTimeout(timer);
        resolve(o);
      });
      // The bytes are copied (not transferred): the caller may keep them.
      worker.postMessage({ id, request });
    });
  }

  dispose(): void {
    this.crash("the import was cancelled");
    this.worker = null;
  }
}

/** The runner of a real page: a module worker where there are workers, inline otherwise. */
export function browserImporter(): ImportRunner {
  if (typeof Worker !== "function") return inlineImporter;
  return new WorkerImporter(() => new Worker(new URL("./import.worker.ts", import.meta.url), { type: "module" }) as unknown as ImportWorkerLike);
}
