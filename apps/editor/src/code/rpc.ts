/**
 * Request and reply over a worker: each request carries an id, the reply echoes it. Used by the three code workers (`ts.worker`,
 * `schema.worker`, and the compiler's own protocol in `play/script-build.ts` has its own). A request can have a deadline: when it
 * passes, the worker is terminated (a script stuck in a loop cannot be interrupted any other way) and the caller is told.
 */

/** The part of a `Worker` the client uses; a test passes a fake. */
export interface RpcPort {
  postMessage(message: unknown): void;
  addEventListener(type: "message", cb: (e: { data: unknown }) => void): void;
  addEventListener(type: "error", cb: (e: { message?: string }) => void): void;
  terminate(): void;
}

/** What a request came back with. */
export type RpcResult<R> = { ok: true; value: R } | { ok: false; reason: "timeout" | "crashed" | "failed"; message: string };

/** How the client waits. */
export interface RpcTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const REAL_TIMERS: RpcTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as number) };

interface Pending {
  resolve(r: RpcResult<unknown>): void;
  timer: unknown;
}

/**
 * A client of one worker. The worker is started on the first request and again after it was terminated.
 *
 * @example
 * const rpc = new RpcClient(() => new Worker(url, { type: "module" }));
 * const r = await rpc.request<Diagnostic[]>({ op: "diagnostics", path }, 5000);
 */
export class RpcClient {
  private port: RpcPort | null = null;
  private next = 1;
  private readonly pending = new Map<number, Pending>();
  /** Workers started so far (a test checks that a timeout starts a fresh one). */
  started = 0;

  constructor(
    private readonly spawn: () => RpcPort,
    private readonly timers: RpcTimers = REAL_TIMERS,
  ) {}

  private ensure(): RpcPort {
    if (this.port !== null) return this.port;
    const port = this.spawn();
    this.started++;
    port.addEventListener("message", (e) => {
      const m = e.data as { id?: number; value?: unknown; error?: string } | null;
      if (m === null || typeof m !== "object" || typeof m.id !== "number") return;
      const p = this.pending.get(m.id);
      if (p === undefined) return;
      this.pending.delete(m.id);
      this.timers.clear(p.timer);
      p.resolve(m.error === undefined ? { ok: true, value: m.value } : { ok: false, reason: "failed", message: m.error });
    });
    port.addEventListener("error", (e) => this.kill("crashed", `the worker stopped: ${e.message ?? "unknown error"}`));
    this.port = port;
    return port;
  }

  /** Ends the worker and answers every waiting request with `reason`. The next request starts a new worker. */
  private kill(reason: "timeout" | "crashed", message: string): void {
    const waiting = [...this.pending.values()];
    this.pending.clear();
    this.port?.terminate();
    this.port = null;
    for (const p of waiting) {
      this.timers.clear(p.timer);
      p.resolve({ ok: false, reason, message });
    }
  }

  /** Sends `message` (with an `id` added) and waits for the reply, at most `timeoutMs` when given. */
  request<R>(message: Record<string, unknown>, timeoutMs?: number): Promise<RpcResult<R>> {
    return new Promise((resolve) => {
      const id = this.next++;
      const timer = timeoutMs === undefined ? null : this.timers.set(() => this.kill("timeout", `no answer in ${timeoutMs} ms`), timeoutMs);
      this.pending.set(id, { resolve: resolve as (r: RpcResult<unknown>) => void, timer });
      try {
        this.ensure().postMessage({ ...message, id });
      } catch (e) {
        this.pending.delete(id);
        if (timer !== null) this.timers.clear(timer);
        resolve({ ok: false, reason: "crashed", message: e instanceof Error ? e.message : String(e) });
      }
    });
  }

  /** Posts a message nobody answers (a file changed). */
  notify(message: Record<string, unknown>): void {
    try {
      this.ensure().postMessage(message);
    } catch {
      // The next request starts over.
    }
  }

  /** Ends the worker. */
  dispose(): void {
    this.kill("crashed", "closed");
  }
}

/** The worker's side: answers each request with `handler`'s result (or its error). */
export function serve(scope: { addEventListener(type: "message", cb: (e: { data: unknown }) => void): void; postMessage(m: unknown): void }, handler: (message: Record<string, unknown>) => unknown): void {
  scope.addEventListener("message", (e) => {
    const m = e.data as Record<string, unknown>;
    const id = m.id;
    try {
      const value = handler(m);
      if (typeof id === "number") scope.postMessage({ id, value });
    } catch (err) {
      if (typeof id === "number") scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
    }
  });
}
