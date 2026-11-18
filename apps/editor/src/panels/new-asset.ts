/**
 * The Assets section's "+" menu: a new blank sprite (opened in a drawing tab), a new palette, or an import. Each new
 * declaration is one undoable command.
 */
import { ZERO_SPAN, type FileNode, type PaletteNode, type SpriteNode } from "@griddle/lang";
import type { Editor } from "../app/editor";
import { activePalette } from "../inspector/node-props";
import { announce } from "../theme/announce";
import { uniqueName } from "../model/tree";

const SNAKE = /^[a-z][a-z0-9_]*$/;

/** Why `name` cannot be a new sprite or palette of the file, or `null`. */
export function validateAssetName(file: FileNode, kind: "sprite" | "palette", name: string): string | null {
  if (!SNAKE.test(name)) return "use snake_case: lower-case letters, digits and _, starting with a letter";
  if (file.decls.some((d) => d.kind === kind && d.name === name)) return `there is already a ${kind} called ${name}`;
  return null;
}

/** A blank `w` x `h` sprite (the transparent character of the active palette, `.` without one). */
export function blankSprite(file: FileNode, name: string, w = 16, h = 16): SpriteNode {
  const pal = activePalette(file);
  const clear = pal?.entries.find((e) => e.color === "transparent")?.char ?? ".";
  const rows = Array.from({ length: h }, () => clear.repeat(w));
  return { kind: "sprite", name, width: w, height: h, palette: pal?.name ?? null, fps: null, from: null, frames: [{ kind: "frame", rows, rowSpans: rows.map(() => ZERO_SPAN) }], span: ZERO_SPAN, comments: [], trailingComments: [] };
}

/** A small starter palette: transparent, black and white. */
export function starterPalette(name: string): PaletteNode {
  const entry = (char: string, color: string) => ({ kind: "palette-entry" as const, char, color, span: ZERO_SPAN, comments: [] });
  return { kind: "palette", name, entries: [entry(".", "transparent"), entry("k", "#000000"), entry("w", "#ffffff")], span: ZERO_SPAN, comments: [], trailingComments: [] };
}

/** Index after the last declaration of `kind` (or after the palettes, or at the top). */
function insertAt(file: FileNode, kind: string): number {
  let at = -1;
  file.decls.forEach((d, i) => {
    if (d.kind === kind || (at < 0 && d.kind === "palette")) at = i;
  });
  return at + 1;
}

/** `WxH` (1 to 256 each) as a size, or `null`. */
export function parseSpriteSize(text: string): { w: number; h: number } | null {
  const m = /^\s*(\d+)\s*[x×*]\s*(\d+)\s*$/i.exec(text);
  if (m === null) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w >= 1 && h >= 1 && w <= 256 && h <= 256 ? { w, h } : null;
}

/**
 * Adds a blank sprite of `size` (`"16x16"`, or `"custom"` to ask for one) after asking for its name, and opens it in a drawing tab.
 */
export function newSprite(editor: Editor, size = "16x16"): void {
  if (size === "custom") {
    editor.ask({
      title: "New sprite",
      label: "Size (width x height, up to 256)",
      initial: "24x24",
      confirm: "Next",
      validate: (v) => (parseSpriteSize(v) === null ? "write a size like 24x24, each side 1 to 256" : null),
      onSubmit: (v) => newSprite(editor, v.trim().replace(/\s+/g, "")),
    });
    return;
  }
  const dims = parseSpriteSize(size) ?? { w: 16, h: 16 };
  const doc = editor.doc.peek();
  if (doc === null) return;
  const taken = new Set(doc.file.peek().decls.flatMap((d) => (d.kind === "sprite" ? [d.name] : [])));
  editor.ask({
    title: `New ${dims.w} × ${dims.h} sprite`,
    label: "Sprite name",
    initial: uniqueName("sprite", taken),
    confirm: "Create",
    validate: (v) => validateAssetName(doc.file.peek(), "sprite", v.trim()),
    onSubmit: (v) => {
      const name = v.trim();
      const file = doc.file.peek();
      if (!doc.run("New sprite", [{ t: "insertDecl", index: insertAt(file, "sprite"), decl: blankSprite(file, name, dims.w, dims.h) }])) return;
      editor.openTab({ kind: "sprite", doc: doc.path, name });
    },
  });
}

/** Asks for a name and adds a starter palette. */
export function newPalette(editor: Editor): void {
  const doc = editor.doc.peek();
  if (doc === null) return;
  const taken = new Set(doc.file.peek().decls.flatMap((d) => (d.kind === "palette" ? [d.name] : [])));
  editor.ask({
    title: "New palette",
    label: "Palette name",
    initial: uniqueName("palette", taken),
    confirm: "Create",
    validate: (v) => validateAssetName(doc.file.peek(), "palette", v.trim()),
    onSubmit: (v) => {
      const name = v.trim();
      if (doc.run("New palette", [{ t: "insertDecl", index: insertAt(doc.file.peek(), "palette"), decl: starterPalette(name) }])) announce(`Added palette ${name}`);
    },
  });
}
