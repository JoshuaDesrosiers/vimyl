import { realpathSync } from "node:fs";

/**
 * Returns `path` as the file system spells it, with an upper-case drive letter on Windows.
 *
 * Vite keys its HTML proxy modules by path string. When the process starts in `c:\work\editor` but the config (or Rollup)
 * resolves `C:\work\editor`, the two spellings name different modules and the build fails with "No matching HTML proxy module
 * found". Normalizing the root once, and deriving every other path from it, keeps one spelling.
 *
 * @example
 * normalizeRoot("c:\\work\\editor"); // "C:\\work\\editor" on Windows
 */
export function normalizeRoot(path: string): string {
  let real = path;
  try {
    real = realpathSync.native(path);
  } catch {
    // A path that does not exist keeps its spelling; only the drive letter is fixed.
  }
  return real.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
}
