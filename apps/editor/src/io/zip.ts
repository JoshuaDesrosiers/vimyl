/**
 * `.zip` import and export of a project, for browsers without the File System Access API and for sharing.
 * Names from a zip are untrusted: they are sanitized with `safePath`, and sizes are checked before anything is inflated.
 */
import { unzipSync, zipSync, type Zippable } from "fflate";
import { extensionOf, fromBytes, safePath, toBytes, type ProjectFiles } from "./files";

/** Limits that keep a hostile archive from exhausting memory. */
export interface ZipLimits {
  /** Most entries read. */
  files: number;
  /** Largest single file, uncompressed, in bytes. */
  fileBytes: number;
  /** Largest total, uncompressed, in bytes. */
  totalBytes: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = { files: 5000, fileBytes: 64 * 1024 * 1024, totalBytes: 256 * 1024 * 1024 };

/** A fixed timestamp, so the same project always makes the same bytes. */
const EPOCH = new Date(Date.UTC(1980, 0, 2, 12)).getTime();

const COMPRESSED = new Set(["png", "gif", "woff", "woff2"]);

/**
 * Writes a project as a zip. Already-compressed images are stored; text is deflated.
 *
 * @example
 * const bytes = zipProject(project.snapshot());
 */
export function zipProject(files: ProjectFiles): Uint8Array {
  const z: Zippable = {};
  for (const [path, content] of [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const safe = safePath(path);
    if (safe === null) continue;
    z[safe] = [toBytes(content), { level: COMPRESSED.has(extensionOf(safe)) ? 0 : 6, mtime: EPOCH }];
  }
  return zipSync(z);
}

/** What `unzipProject` found. */
export interface Unzipped {
  files: ProjectFiles;
  /** Entries that were left out, with the reason. */
  skipped: { path: string; reason: string }[];
  /** The name of the single top-level folder when the whole archive was inside one (it is stripped from the paths). */
  folder: string | null;
}

const IGNORED = /(^|\/)(__MACOSX|\.git|node_modules)(\/|$)|(^|\/)\.DS_Store$/;

/**
 * Reads a project from zip bytes. Unsafe paths, ignored folders and entries over the limits are skipped and reported;
 * a corrupt archive returns `null`. Text files become strings, the rest bytes.
 *
 * @example
 * const r = unzipProject(new Uint8Array(await file.arrayBuffer()));
 */
export function unzipProject(bytes: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): Unzipped | null {
  const skipped: Unzipped["skipped"] = [];
  let count = 0;
  let total = 0;
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(bytes, {
      filter(f) {
        if (f.name.endsWith("/")) return false;
        const safe = safePath(f.name);
        if (safe === null) {
          skipped.push({ path: f.name, reason: "unsafe path" });
          return false;
        }
        if (IGNORED.test(safe)) return false;
        if (f.originalSize > limits.fileBytes) {
          skipped.push({ path: f.name, reason: "file too large" });
          return false;
        }
        if (count + 1 > limits.files) {
          skipped.push({ path: f.name, reason: "too many files" });
          return false;
        }
        if (total + f.originalSize > limits.totalBytes) {
          skipped.push({ path: f.name, reason: "archive too large" });
          return false;
        }
        count++;
        total += f.originalSize;
        return true;
      },
    });
  } catch {
    return null;
  }
  const entries = Object.entries(raw).flatMap(([name, data]) => {
    const safe = safePath(name);
    return safe === null ? [] : [[safe, data] as const];
  });
  // A zip made from a folder has one top-level directory; strip it.
  const tops = new Set(entries.map(([p]) => p.split("/")[0]!));
  const strip = tops.size === 1 && entries.every(([p]) => p.includes("/"));
  const folder = strip ? [...tops][0]! : null;
  const files: ProjectFiles = new Map();
  for (const [p, data] of entries) {
    const path = strip ? p.slice(folder!.length + 1) : p;
    files.set(path, fromBytes(path, data));
  }
  return { files, skipped, folder };
}
