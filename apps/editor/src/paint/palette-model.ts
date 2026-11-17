/**
 * The planners that edit a palette (which palette is being painted with is `palette-of.ts`: the entry needs that one, this file loads
 * with the paint panels). Every planner
 * returns operations for `doc.run`, so editing a palette is one undo step however many sprites it touches.
 *
 * Palette edits change the atlas indices (a color's place in the LUT), so the stage rebuilds the scene after them (`patchesFor` has no
 * in-place patch for `replaceDecl`). Choosing a preset is different: it only swaps LUT rows (`RenderAssets.applyPreset`).
 */
import { contrastRatio } from "@griddle/a11y";
import { ZERO_SPAN, type FileNode, type PaletteEntryNode, type PaletteNode, type SceneNode, type SpriteNode } from "@griddle/lang";
import { parseColor } from "@griddle/render";
import type { Op } from "../model/ops";
import type { PalettePresetDef } from "../inspector/node-props";
import type { PaintPalette } from "./pixels";

/** The palette declaration called `name`, with its index in `file.decls`. */
export function paletteDecl(file: FileNode, name: string): { decl: PaletteNode; index: number } | null {
  for (let i = 0; i < file.decls.length; i++) {
    const d = file.decls[i]!;
    if (d.kind === "palette" && d.name === name) return { decl: d, index: i };
  }
  return null;
}

/** Whether a sprite draws with the palette `name` (it names it, or it names none and this is the file's first palette). */
function usesPalette(file: FileNode, sprite: SpriteNode, name: string): boolean {
  if (sprite.palette !== null) return sprite.palette === name;
  const first = file.decls.find((d) => d.kind === "palette");
  return first !== undefined && first.kind === "palette" && first.name === name;
}

/** The sprites of a palette, with their index in `file.decls`. */
export function spritesOf(file: FileNode, palette: string): { decl: SpriteNode; index: number }[] {
  const out: { decl: SpriteNode; index: number }[] = [];
  file.decls.forEach((d, index) => {
    if (d.kind === "sprite" && usesPalette(file, d, palette)) out.push({ decl: d, index });
  });
  return out;
}

/** How many pixels of the palette's sprites are `char`. */
export function pixelCount(file: FileNode, palette: string, char: string): number {
  let n = 0;
  for (const { decl } of spritesOf(file, palette)) for (const f of decl.frames) for (const row of f.rows) for (const c of row) if (c === char) n++;
  return n;
}

// ------------------------------------------------------------------ characters and colors

/** Characters a palette entry may not use: they end or open things in the `.grd` syntax (see the validator). */
const FORBIDDEN = new Set(["{", "}", "#", '"', "/"]);

/**
 * Why `char` cannot be a new palette character, or `null` when it can.
 *
 * @example
 * charProblem(pal, "kk"); // "a palette character is one character"
 */
export function charProblem(existing: readonly string[], char: string): string | null {
  if ([...char].length !== 1 || char.length !== 1) return "a palette character is one character";
  if (char.trim() === "") return "a palette character cannot be a space";
  if (FORBIDDEN.has(char)) return `\`${char}\` cannot be a palette character (it is part of the syntax)`;
  if (existing.includes(char)) return `\`${char}\` is already in this palette`;
  return null;
}

const CHAR_POOL = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+*=~@$%&!?:;<>^|-_";

/** The first character of a pool of letters, digits and symbols that the palette does not have yet, or `null` when all are taken. */
export function freeChar(existing: readonly string[]): string | null {
  for (const c of CHAR_POOL) if (!existing.includes(c)) return c;
  return null;
}

/** `#rrggbb` (or `#rrggbbaa`), lowercase, or `null` when the text is not a color. Accepts a missing `#` and `#rgb`. */
export function normalizeHex(text: string): string | null {
  let t = text.trim().toLowerCase();
  if (t === "transparent") return t;
  if (!t.startsWith("#")) t = `#${t}`;
  if (/^#[0-9a-f]{3}$/.test(t)) t = `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  return parseColor(t) === null ? null : t;
}

function entryNode(char: string, color: string): PaletteEntryNode {
  return { kind: "palette-entry", char, color, span: ZERO_SPAN, comments: [] };
}

function replacePalette(file: FileNode, name: string, entries: PaletteEntryNode[]): Op | null {
  const p = paletteDecl(file, name);
  return p === null ? null : { t: "replaceDecl", index: p.index, decl: { ...p.decl, entries } };
}

/**
 * Adds a color at the end of a palette. `char` defaults to the first free character. Returns `null` when the color or character is
 * not valid (use {@link normalizeHex} and {@link charProblem} to say why).
 *
 * @example
 * const op = addColorOp(file, "sweetie", "#ff00ff");
 */
export function addColorOp(file: FileNode, palette: string, color: string, char?: string): Op | null {
  const p = paletteDecl(file, palette);
  const hex = normalizeHex(color);
  if (p === null || hex === null) return null;
  const chars = p.decl.entries.map((e) => e.char);
  const c = char ?? freeChar(chars);
  if (c === null || charProblem(chars, c) !== null) return null;
  return replacePalette(file, palette, [...p.decl.entries, entryNode(c, hex)]);
}

/** Sets the color of an entry. `null` when the entry or the color does not exist. */
export function setColorOp(file: FileNode, palette: string, char: string, color: string): Op | null {
  const p = paletteDecl(file, palette);
  const hex = normalizeHex(color);
  if (p === null || hex === null) return null;
  const at = p.decl.entries.findIndex((e) => e.char === char);
  if (at < 0 || p.decl.entries[at]!.color === hex) return null;
  const entries = p.decl.entries.slice();
  entries[at] = { ...entries[at]!, color: hex };
  return replacePalette(file, palette, entries);
}

/** Moves an entry to another place in the palette (the number keys and the atlas indices follow the order). */
export function moveColorOp(file: FileNode, palette: string, char: string, to: number): Op | null {
  const p = paletteDecl(file, palette);
  if (p === null) return null;
  const from = p.decl.entries.findIndex((e) => e.char === char);
  if (from < 0 || to < 0 || to >= p.decl.entries.length || to === from) return null;
  const entries = p.decl.entries.slice();
  const [e] = entries.splice(from, 1);
  entries.splice(to, 0, e!);
  return replacePalette(file, palette, entries);
}

/** The operations that rewrite `from` as `into` in every frame of every sprite of the palette. */
function rewriteSprites(file: FileNode, palette: string, from: string, into: string): Op[] {
  const ops: Op[] = [];
  for (const { decl, index } of spritesOf(file, palette)) {
    let changed = false;
    const frames = decl.frames.map((f) => {
      const rows = f.rows.map((r) => (r.includes(from) ? r.split(from).join(into) : r));
      if (rows.some((r, i) => r !== f.rows[i])) {
        changed = true;
        return { ...f, rows };
      }
      return f;
    });
    if (changed) ops.push({ t: "replaceDecl", index, decl: { ...decl, frames } });
  }
  return ops;
}

/** Node props that hold a palette character, and timeline properties that animate one. */
const CHAR_PROPS = ["fill", "color"];

function mapNodes(nodes: readonly SceneNode[], from: string, into: string): { nodes: SceneNode[]; changed: boolean } {
  let changed = false;
  const out = nodes.map((n) => {
    let props = n.props;
    for (const key of CHAR_PROPS) {
      const v = props[key];
      if (v !== undefined && v.t === "ident" && v.v === from) props = { ...props, [key]: { t: "ident", v: into } };
    }
    const kids = mapNodes(n.children, from, into);
    if (props === n.props && !kids.changed) return n;
    changed = true;
    return { ...n, props, children: kids.nodes };
  });
  return { nodes: out, changed };
}

/** Whether a character can be written as a timeline key value (an identifier). */
const IDENT = /^[A-Za-z_]$/;

/**
 * Why `from` cannot be replaced by `into` in the places outside sprites that name it, or `null` when it can. A timeline key holds a
 * name, so it can only be changed to a letter or an underscore; the transparent character `.` is not one.
 */
export function referenceProblem(file: FileNode, palette: string, from: string, into: string): string | null {
  const first = file.decls.find((d) => d.kind === "palette");
  if (first === undefined || first.kind !== "palette" || first.name !== palette || IDENT.test(into)) return null;
  for (const d of file.decls) {
    if (d.kind !== "timeline") continue;
    for (const t of d.tracks) {
      if (CHAR_PROPS.includes(t.prop) && t.keys.some((k) => k.value.t === "ident" && k.value.v === from)) {
        return `${from} is used by timeline ${d.name} (${t.node}.${t.prop}), which can only name letter colors: choose a letter`;
      }
    }
  }
  return null;
}

/**
 * The operations that rewrite uses of the palette character `from` outside sprites: an artboard's `bg=`, a node's `fill=` and `color=`,
 * and timeline keys of those properties. Characters resolve against the first palette of the file, so only that palette's characters
 * are referenced this way.
 */
function rewriteReferences(file: FileNode, palette: string, from: string, into: string): Op[] {
  const first = file.decls.find((d) => d.kind === "palette");
  if (first === undefined || first.kind !== "palette" || first.name !== palette) return [];
  const ops: Op[] = [];
  file.decls.forEach((d, index) => {
    if (d.kind === "artboard") {
      const r = mapNodes(d.nodes, from, into);
      const bg = d.bg === from ? into : d.bg;
      if (r.changed || bg !== d.bg) ops.push({ t: "replaceDecl", index, decl: { ...d, bg, nodes: r.nodes } });
    } else if (d.kind === "prefab") {
      const r = mapNodes(d.children, from, into);
      if (r.changed) ops.push({ t: "replaceDecl", index, decl: { ...d, children: r.nodes } });
    } else if (d.kind === "timeline") {
      let changed = false;
      const tracks = d.tracks.map((t) => {
        if (!CHAR_PROPS.includes(t.prop)) return t;
        const keys = t.keys.map((k) => (k.value.t === "ident" && k.value.v === from ? { ...k, value: { t: "ident" as const, v: into } } : k));
        if (keys.every((k, i) => k === t.keys[i])) return t;
        changed = true;
        return { ...t, keys };
      });
      if (changed) ops.push({ t: "replaceDecl", index, decl: { ...d, tracks } });
    }
  });
  return ops;
}

/**
 * Removes a color. Pixels and references that used it become `into` (a palette character, usually the transparent one), so no sprite
 * or node is left with a character the palette lacks. The sprite, node and palette edits are one command.
 */
export function removeColorOps(file: FileNode, palette: string, char: string, into: string): Op[] {
  const p = paletteDecl(file, palette);
  if (p === null || char === into || !p.decl.entries.some((e) => e.char === into) || !p.decl.entries.some((e) => e.char === char)) return [];
  if (referenceProblem(file, palette, char, into) !== null) return [];
  const palOp = replacePalette(file, palette, p.decl.entries.filter((e) => e.char !== char));
  return palOp === null ? [] : [...rewriteSprites(file, palette, char, into), ...rewriteReferences(file, palette, char, into), palOp];
}

/**
 * The remap tool: merges `from` into `to` across all the palette's sprites (every pixel of `from` becomes `to`) and the references to it
 * (backgrounds, fills, text colors, timeline keys), and drops the `from` entry unless `keep` is set. One command.
 *
 * @example
 * doc.run("Merge colors", remapOps(file, "sweetie", "s", "k"));
 */
export function remapOps(file: FileNode, palette: string, from: string, to: string, keep = false): Op[] {
  const p = paletteDecl(file, palette);
  if (p === null || from === to || !p.decl.entries.some((e) => e.char === from) || !p.decl.entries.some((e) => e.char === to)) return [];
  if (!keep && referenceProblem(file, palette, from, to) !== null) return [];
  const ops = [...rewriteSprites(file, palette, from, to), ...(keep ? [] : rewriteReferences(file, palette, from, to))];
  if (!keep) {
    const palOp = replacePalette(file, palette, p.decl.entries.filter((e) => e.char !== from));
    if (palOp !== null) ops.push(palOp);
  }
  return ops;
}

/**
 * Writes a preset's colors into the file's palettes: each palette entry whose character the preset knows takes the preset's color.
 * Characters the preset does not know, and transparent entries, stay. Returns no operations when nothing would change.
 */
export function applyPresetOps(file: FileNode, preset: PalettePresetDef): Op[] {
  const ops: Op[] = [];
  file.decls.forEach((d, index) => {
    if (d.kind !== "palette") return;
    let changed = false;
    const entries = d.entries.map((e) => {
      const c = preset.colors[e.char];
      if (c === undefined || c === null || e.color === "transparent" || e.color === c) return e;
      changed = true;
      return { ...e, color: c };
    });
    if (changed) ops.push({ t: "replaceDecl", index, decl: { ...d, entries } });
  });
  return ops;
}

// ------------------------------------------------------------------ warnings

/** A problem with a palette's colors. Always carries words: color is never the only signal. */
export interface PaletteWarning {
  kind: "low-contrast" | "duplicate" | "unreadable";
  /** The palette characters involved. */
  chars: string[];
  message: string;
}

/** Contrast of UI and graphics against their background (WCAG 1.4.11), and of text (WCAG 1.4.3). */
export const UI_CONTRAST = 3;
export const TEXT_CONTRAST = 4.5;

/**
 * Checks a palette: colors that are hard to see on the artboard's background (below 3:1), colors that are exactly the same as
 * another, and whether any two colors reach 4.5:1 (without such a pair the palette cannot show readable text).
 *
 * @param bg the palette character of the artboard background, or `null`.
 *
 * @example
 * paletteWarnings(pal, "k").map((w) => w.message);
 */
export function paletteWarnings(pal: PaintPalette, bg: string | null): PaletteWarning[] {
  const out: PaletteWarning[] = [];
  const opaque = pal.colors.flatMap((c) => {
    const packed = c.color === null ? null : parseColor(c.color);
    return packed === null || packed === 0 ? [] : [{ char: c.char, hex: c.color!.slice(0, 7), packed }];
  });
  const back = bg === null ? null : opaque.find((c) => c.char === bg);
  if (back !== undefined && back !== null) {
    const weak = opaque.flatMap((c) => {
      const r = c.char === back.char ? Infinity : contrastRatio(c.packed, back.packed);
      return r < UI_CONTRAST ? [{ c, r }] : [];
    });
    if (weak.length > 0) {
      out.push({
        kind: "low-contrast",
        chars: weak.map((w) => w.c.char),
        message: `${weak.map((w) => `${w.c.char} (${w.r.toFixed(1)}:1)`).join(", ")} ${weak.length === 1 ? "is" : "are"} hard to see on the background ${back.char}: graphics need ${UI_CONTRAST}:1`,
      });
    }
  }
  const seen = new Map<string, string>();
  for (const c of opaque) {
    const first = seen.get(c.hex);
    if (first === undefined) seen.set(c.hex, c.char);
    else out.push({ kind: "duplicate", chars: [first, c.char], message: `${first} and ${c.char} are the same color ${c.hex}` });
  }
  let best = 0;
  for (let i = 0; i < opaque.length; i++) for (let j = i + 1; j < opaque.length; j++) best = Math.max(best, contrastRatio(opaque[i]!.packed, opaque[j]!.packed));
  if (opaque.length >= 2 && best < TEXT_CONTRAST) out.push({ kind: "unreadable", chars: [], message: `no two colors reach ${TEXT_CONTRAST}:1 (best is ${best.toFixed(1)}:1), so text cannot be read in this palette` });
  return out;
}

/** The palette character of the first artboard's background, or `null`. */
export function backgroundChar(file: FileNode): string | null {
  for (const d of file.decls) if (d.kind === "artboard") return d.bg;
  return null;
}
