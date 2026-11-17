/**
 * From an import outcome to document operations. One import is one command: the new palette, the sprites, their nine-slice rules,
 * a sprite node for each in the active artboard (layers stack at 0,0 like they do in Aseprite), and a timeline for each tag.
 *
 * Names are made unique here, where the file's names are known (the worker only knows the file it reads).
 */
import { ZERO_SPAN, type DeclNode, type FileNode, type FrameNode, type NineSliceNode, type PaletteEntryNode, type PaletteNode, type SpriteNode, type TimelineNode } from "@griddle/lang";
import { newNode, type Op } from "../model/ops";
import { allNodeIds, findOwner, rootsOf, takenNames, uniqueName } from "../model/tree";
import type { ImportOutcome } from "./types";

/** What an import will do. */
export interface ImportPlan {
  ops: Op[];
  /** Names the sprites got. */
  sprites: string[];
  /** The palette the sprites use. */
  palette: string;
  /** Ids of the sprite nodes added to the artboard. */
  nodes: string[];
  timelines: string[];
  /** One line saying what happened, for the live region. */
  summary: string;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Plans the operations of an import. `owner` is the artboard that gets the sprite nodes (and so the timelines); without one only the
 * assets are added. Returns `null` when the outcome has nothing to add.
 *
 * @example
 * const plan = planImport(doc.file.value, outcome, "Hud");
 * if (plan !== null) doc.run(`Import ${name}`, plan.ops);
 */
export function planImport(file: FileNode, out: ImportOutcome, owner: string | null): ImportPlan | null {
  if (!out.ok || out.sprites.length === 0) return null;
  const taken = takenNames(file);
  const ops: Op[] = [];
  let decls = file.decls.length;
  const kinds = file.decls.map((d) => d.kind);
  const insert = (index: number, decl: PaletteNode | SpriteNode | NineSliceNode | TimelineNode): number => {
    ops.push({ t: "insertDecl", index, decl });
    kinds.splice(index, 0, decl.kind);
    decls++;
    return index + 1;
  };
  const after = (kind: DeclNode["kind"]): number => {
    const found = kinds.lastIndexOf(kind);
    return found < 0 ? -1 : found + 1;
  };

  // The palette: after the last palette, or first in the file.
  let palette = out.palette;
  if (out.newPalette !== null) {
    palette = uniqueName(out.newPalette.name, taken);
    taken.add(palette);
    const entries: PaletteEntryNode[] = out.newPalette.entries.map((e) => ({ kind: "palette-entry", char: e.char, color: e.color, span: ZERO_SPAN, comments: [] }));
    insert(Math.max(0, after("palette")), { kind: "palette", name: palette, entries, span: ZERO_SPAN, comments: [], trailingComments: [] });
  }

  // Sprites, after the last sprite (or the palettes).
  const names = new Map<string, string>();
  let at = Math.max(after("sprite"), after("palette"), 0);
  for (const s of out.sprites) {
    const name = uniqueName(s.name, taken);
    taken.add(name);
    names.set(s.name, name);
    const frames: FrameNode[] = s.frames.map((rows) => ({ kind: "frame", rows, rowSpans: rows.map(() => ZERO_SPAN) }));
    at = insert(at, { kind: "sprite", name, width: s.width, height: s.height, palette, fps: s.fps, from: null, frames, span: ZERO_SPAN, comments: [], trailingComments: [] });
  }
  at = Math.max(after("nineslice"), at);
  for (const r of out.slices) {
    const sprite = names.get(r.sprite);
    if (sprite === undefined) continue;
    at = insert(at, { kind: "nineslice", sprite, top: r.top, right: r.right, bottom: r.bottom, left: r.left, fill: "stretch", span: ZERO_SPAN, comments: [], trailingComments: [] });
  }

  // Nodes and timelines need an artboard to live in.
  const board = owner === null ? null : findOwner(file, owner);
  const nodes: string[] = [];
  const timelines: string[] = [];
  if (board !== null && board.kind === "artboard") {
    const ids = allNodeIds(file);
    const nodeOf = new Map<string, string>();
    let index = rootsOf(board).length;
    for (const s of out.sprites) {
      const sprite = names.get(s.name)!;
      const id = uniqueName(sprite, ids);
      ids.add(id);
      nodeOf.set(sprite, id);
      nodes.push(id);
      ops.push({ t: "insertNode", owner: board.name, parent: null, index: index++, node: newNode("sprite", id, { at: { t: "vec", x: 0, y: 0 }, sprite: { t: "ident", v: sprite } }) });
    }
    for (const tag of out.tags) {
      const sprite = names.get(tag.sprite);
      const node = sprite === undefined ? undefined : nodeOf.get(sprite);
      if (node === undefined) continue;
      const name = uniqueName(tag.name, taken);
      taken.add(name);
      timelines.push(name);
      const tl: TimelineNode = {
        kind: "timeline",
        name,
        frames: tag.frames,
        fps: tag.fps,
        loop: tag.loop,
        tracks: [{ kind: "track", node, prop: "frame", keys: tag.keys.map((k) => ({ kind: "key", frame: k.frame, value: { t: "num", v: k.value }, span: ZERO_SPAN })), span: ZERO_SPAN, comments: [] }],
        span: ZERO_SPAN,
        comments: [],
        trailingComments: [],
      };
      insert(decls, tl);
    }
  }
  const sprites = out.sprites.map((s) => names.get(s.name)!);
  const parts = [`${plural(sprites.length, "sprite")} (${sprites.join(", ")})`];
  if (out.newPalette !== null) parts.push(`new palette ${palette} with ${plural(out.summary.colors, "color")}`);
  else parts.push(`palette ${palette}${out.summary.quantized > 0 ? `, ${plural(out.summary.quantized, "pixel")} matched to the nearest color` : ""}`);
  if (out.slices.length > 0) parts.push(plural(out.slices.length, "nine-slice rule"));
  if (timelines.length > 0) parts.push(plural(timelines.length, "timeline"));
  else if (out.tags.length > 0) parts.push("tags skipped: no artboard to put the sprites on");
  return { ops, sprites, palette, nodes, timelines, summary: `Imported ${parts.join(", ")}` };
}
