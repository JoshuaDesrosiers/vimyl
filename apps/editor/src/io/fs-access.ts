/**
 * Reading and writing a project folder through the File System Access API. The code works on the small
 * interfaces below, which `FileSystemDirectoryHandle` satisfies, so tests use an in-memory folder and a browser
 * without the API (Firefox, Safari) simply never gets here: see `session.ts` for the zip fallback.
 */
import { fromBytes, safePath, toBytes, type ProjectFiles } from "./files";

/** The part of `FileSystemFileHandle` the editor uses. */
export interface FsFileHandle {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; readonly size: number }>;
  createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
}

/** The part of `FileSystemDirectoryHandle` the editor uses. */
export interface FsDirHandle {
  readonly kind: "directory";
  readonly name: string;
  entries(): AsyncIterable<[string, FsFileHandle | FsDirHandle]>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FsFileHandle>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsDirHandle>;
}

/** Folders never read: they are large and not part of a project. */
const SKIP_DIRS = new Set([".git", "node_modules", ".vite", "dist", ".DS_Store"]);
/** The deepest folder nesting read (guards against link cycles). */
const MAX_DEPTH = 8;

/** Whether this window can pick a folder to read and write. Feature-detected, never by user agent. */
export function supportsDirectoryPicker(w: { showDirectoryPicker?: unknown } = globalThis as { showDirectoryPicker?: unknown }): boolean {
  return typeof w.showDirectoryPicker === "function";
}

/**
 * Asks the user for a project folder with read and write access. Returns `null` when they cancel.
 *
 * @example
 * const dir = await pickDirectory(window);
 */
export async function pickDirectory(w: { showDirectoryPicker?: (o: { mode: "readwrite"; id: string }) => Promise<FsDirHandle> }): Promise<FsDirHandle | null> {
  if (typeof w.showDirectoryPicker !== "function") return null;
  try {
    return await w.showDirectoryPicker({ mode: "readwrite", id: "griddle-project" });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return null;
    throw e;
  }
}

/** Reads every file of a folder, recursively. Text files become strings. */
export async function readDirectory(dir: FsDirHandle, prefix = "", depth = 0): Promise<ProjectFiles> {
  const out: ProjectFiles = new Map();
  if (depth > MAX_DEPTH) return out;
  for await (const [name, handle] of dir.entries()) {
    if (SKIP_DIRS.has(name)) continue;
    const path = prefix === "" ? name : `${prefix}/${name}`;
    if (handle.kind === "directory") {
      for (const [p, c] of await readDirectory(handle, path, depth + 1)) out.set(p, c);
    } else {
      const file = await handle.getFile();
      out.set(path, fromBytes(path, new Uint8Array(await file.arrayBuffer())));
    }
  }
  return out;
}

/** Writes files into a folder, creating subfolders. Paths that climb out of the folder are refused. */
export async function writeFiles(dir: FsDirHandle, files: ProjectFiles): Promise<void> {
  for (const [path, content] of files) {
    const safe = safePath(path);
    if (safe === null) throw new Error(`refusing to write "${path}": the path leaves the project folder`);
    const parts = safe.split("/");
    const name = parts.pop()!;
    let d = dir;
    for (const part of parts) d = await d.getDirectoryHandle(part, { create: true });
    const handle = await d.getFileHandle(name, { create: true });
    const w = await handle.createWritable();
    await w.write(toBytes(content));
    await w.close();
  }
}
