/**
 * The editor's side of the TypeScript worker: keeps the worker's copy of the scripts in step, and asks it for diagnostics,
 * completions and definitions. The worker starts on the first request (Code mode's first entry); a worker that dies is replaced
 * and given the scripts again.
 */
import { RpcClient, type RpcPort } from "./rpc";
import type { TsCompletion, TsDefinition, TsDiagnostic } from "./ts/ts-service";

/** Longest the editor waits for the language service (the first check loads the libraries). */
const WAIT_MS = 30_000;

export class TsClient {
  private rpc: RpcClient;
  /** What the worker has: path to text. */
  private sent = new Map<string, string>();
  private started = 0;

  constructor(private readonly spawn: () => RpcPort) {
    this.rpc = new RpcClient(spawn);
  }

  /** Brings the worker's scripts to `scripts` (path to text): sends what is new or changed and removes what is gone. */
  async sync(scripts: ReadonlyMap<string, string>): Promise<void> {
    // A replaced worker has nothing: send it all again.
    if (this.rpc.started !== this.started) {
      this.started = this.rpc.started;
      this.sent = new Map();
    }
    const files: [string, string][] = [];
    for (const [path, text] of scripts) if (this.sent.get(path) !== text) files.push([path, text]);
    const remove = [...this.sent.keys()].filter((p) => !scripts.has(p));
    if (files.length === 0 && remove.length === 0) return;
    const r = await this.rpc.request({ op: "set", files, remove }, WAIT_MS);
    if (r.ok) {
      for (const [p, t] of files) this.sent.set(p, t);
      for (const p of remove) this.sent.delete(p);
      this.started = this.rpc.started;
    } else this.sent = new Map();
  }

  /** The type errors of a script, as of the last `sync`. */
  async diagnostics(path: string): Promise<TsDiagnostic[]> {
    const r = await this.rpc.request<TsDiagnostic[]>({ op: "diagnostics", path }, WAIT_MS);
    return r.ok ? r.value : [];
  }

  /** The completions at a position. */
  async completions(path: string, pos: number): Promise<TsCompletion[]> {
    const r = await this.rpc.request<TsCompletion[]>({ op: "completions", path, pos }, WAIT_MS);
    return r.ok ? r.value : [];
  }

  /** The definition of the symbol at a position. */
  async definition(path: string, pos: number): Promise<TsDefinition | null> {
    const r = await this.rpc.request<TsDefinition | null>({ op: "definition", path, pos }, WAIT_MS);
    return r.ok ? r.value : null;
  }

  /** Ends the worker. */
  dispose(): void {
    this.rpc.dispose();
    this.sent = new Map();
  }
}
