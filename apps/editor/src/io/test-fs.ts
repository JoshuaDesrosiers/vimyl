/**
 * TEST-ONLY: an in-memory folder that implements the file-system handle interfaces, and a fake session environment.
 */
import { toBytes } from "./files";
import type { FsDirHandle, FsFileHandle } from "./fs-access";
import { MemoryDraftStore } from "./idb";
import type { SessionEnv } from "./session";
import type { Timers } from "./autosave";

/** A folder in memory. `writes` records every file written, in order. */
export class MemoryDir implements FsDirHandle {
  readonly kind = "directory" as const;
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Map<string, MemoryDir>();
  readonly writes: string[] = [];

  constructor(
    readonly name: string,
    private readonly root: MemoryDir | null = null,
    private readonly path = "",
  ) {}

  private get top(): MemoryDir {
    return this.root ?? this;
  }

  async *entries(): AsyncIterable<[string, FsFileHandle | FsDirHandle]> {
    for (const name of this.files.keys()) yield [name, await this.getFileHandle(name)];
    for (const [name, d] of this.dirs) yield [name, d];
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FsFileHandle> {
    if (!this.files.has(name)) {
      if (options?.create !== true) throw new Error(`no file ${name}`);
      this.files.set(name, new Uint8Array());
    }
    const files = this.files;
    const log = this.top.writes;
    const full = this.path === "" ? name : `${this.path}/${name}`;
    return {
      kind: "file",
      name,
      getFile: async () => ({ arrayBuffer: async () => files.get(name)!.slice().buffer as ArrayBuffer, size: files.get(name)!.length }),
      createWritable: async () => {
        let data = new Uint8Array();
        return {
          write: async (d: Uint8Array) => {
            data = d;
          },
          close: async () => {
            files.set(name, data);
            log.push(full);
          },
        };
      },
    };
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsDirHandle> {
    let d = this.dirs.get(name);
    if (d === undefined) {
      if (options?.create !== true) throw new Error(`no folder ${name}`);
      d = new MemoryDir(name, this.top, this.path === "" ? name : `${this.path}/${name}`);
      this.dirs.set(name, d);
    }
    return d;
  }

  /** Puts a file (and its folders) in place without recording a write. */
  put(path: string, content: string | Uint8Array): void {
    const parts = path.split("/");
    const name = parts.pop()!;
    let d: MemoryDir = this;
    for (const p of parts) {
      let next = d.dirs.get(p);
      if (next === undefined) {
        next = new MemoryDir(p, this.top, d.path === "" ? p : `${d.path}/${p}`);
        d.dirs.set(p, next);
      }
      d = next;
    }
    d.files.set(name, toBytes(content));
  }

  /** The text of a file by path, or `undefined`. */
  text(path: string): string | undefined {
    const parts = path.split("/");
    const name = parts.pop()!;
    let d: MemoryDir | undefined = this;
    for (const p of parts) d = d?.dirs.get(p);
    const b = d?.files.get(name);
    return b === undefined ? undefined : new TextDecoder().decode(b);
  }
}

/** Timers a test steps by hand. */
export class FakeTimers implements Timers {
  private next = 1;
  readonly active = new Map<number, { fn: () => void; ms: number }>();
  setInterval(fn: () => void, ms: number): unknown {
    const id = this.next++;
    this.active.set(id, { fn, ms });
    return id;
  }
  clearInterval(h: unknown): void {
    this.active.delete(h as number);
  }
  /** Runs every interval callback once. */
  fire(): void {
    for (const t of [...this.active.values()]) t.fn();
  }
}

/** A session environment with in-memory everything. */
export interface FakeEnv extends SessionEnv {
  messages: string[];
  downloads: { name: string; bytes: Uint8Array }[];
  nextDir: MemoryDir | null;
  nextFile: { name: string; bytes: Uint8Array } | null;
  directory: boolean;
  timers: FakeTimers;
  drafts: MemoryDraftStore;
}

export function fakeEnv(directory = true): FakeEnv {
  const env: FakeEnv = {
    messages: [],
    downloads: [],
    nextDir: null,
    nextFile: null,
    directory,
    timers: new FakeTimers(),
    drafts: new MemoryDraftStore(),
    supportsDirectory: () => env.directory,
    pickDirectory: async () => env.nextDir,
    pickFile: async () => env.nextFile,
    download: (name, bytes) => void env.downloads.push({ name, bytes }),
    announce: (m) => void env.messages.push(m),
    now: () => 1000,
  };
  return env;
}
