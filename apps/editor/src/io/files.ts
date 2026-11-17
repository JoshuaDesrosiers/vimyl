/**
 * The shape of a project on disk: a folder of `*.grd` files, `scripts/*.ts` and imported images. Paths are
 * relative to the project folder and use `/`.
 */

/** Text files are strings, everything else is bytes. */
export type FileContent = string | Uint8Array;

/** A project folder as a map from relative path to content. */
export type ProjectFiles = Map<string, FileContent>;

const TEXT_EXTENSIONS = new Set(["grd", "ts", "tsx", "js", "mjs", "json", "md", "txt", "css", "html", "svg"]);

/** The lowercase extension of `path` without the dot, or an empty string. */
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** True when the file is read and written as text. */
export function isTextPath(path: string): boolean {
  return TEXT_EXTENSIONS.has(extensionOf(path));
}

/** True for a `.grd` document. */
export function isGrdPath(path: string): boolean {
  return extensionOf(path) === "grd";
}

/** True for a component script under `scripts/`. */
export function isScriptPath(path: string): boolean {
  return /^scripts\/.+\.ts$/.test(path);
}

/** True for an image the project can import (PNG; Aseprite files are binary assets as well). */
export function isAssetPath(path: string): boolean {
  return ["png", "aseprite", "ase", "gif", "ttf", "woff", "woff2"].includes(extensionOf(path));
}

/**
 * Makes a path safe to join under a project folder: converts backslashes, drops empty and `.` parts, and returns `null`
 * for a path that climbs out (`..`), is absolute, or is empty. Used for every name that comes from a zip or a folder listing.
 *
 * @example
 * safePath("scripts\\Mover.ts"); // "scripts/Mover.ts"
 * safePath("../evil"); // null
 */
export function safePath(path: string): string | null {
  const parts: string[] = [];
  const raw = path.replace(/\\/g, "/");
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) return null;
  for (const p of raw.split("/")) {
    if (p === "" || p === ".") continue;
    if (p === "..") return null;
    if (p.includes("\0")) return null;
    parts.push(p);
  }
  return parts.length === 0 ? null : parts.join("/");
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

/** Content as bytes (text is encoded as UTF-8). */
export function toBytes(c: FileContent): Uint8Array {
  return typeof c === "string" ? encoder.encode(c) : c;
}

/** Content as text (bytes are decoded as UTF-8, lossy). */
export function toText(c: FileContent): string {
  return typeof c === "string" ? c : decoder.decode(c);
}

/** Decodes bytes read from disk according to the path: text files become strings. */
export function fromBytes(path: string, bytes: Uint8Array): FileContent {
  return isTextPath(path) ? decoder.decode(bytes) : bytes;
}

/** Structural equality of two contents. */
export function sameContent(a: FileContent, b: FileContent): boolean {
  if (typeof a === "string" || typeof b === "string") return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
