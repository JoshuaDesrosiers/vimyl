/**
 * What the inspector shows for a scene node besides its components: the transform and the properties of each node form,
 * the binding expression, and the artboard and palette helpers. Pure functions over the AST.
 */
import { BLEND_MODES, BUILTIN_FONT, MAX_TEXT_SIZE, hasErrors, parse, printExpr, type Expr, type FileNode, type NodeType, type PaletteNode, type SceneNode, type Value } from "@griddle/lang";
import type { Op } from "../model/ops";
import type { NodeAddr } from "../model/tree";

/** How a node property is edited. */
export type PropKind = "vec" | "char" | "str" | "sprite" | "align" | "font" | "textsize" | "opacity" | "blend" | "frame";

/** One property row of a node form. */
export interface PropSpec {
  key: string;
  kind: PropKind;
  label: string;
  /** A vec shown as `x` / `y` (position) or `w` / `h` (size). */
  axes?: readonly [string, string];
}

const AT: PropSpec = { key: "at", kind: "vec", label: "position", axes: ["x", "y"] };
const SIZE: PropSpec = { key: "size", kind: "vec", label: "size", axes: ["w", "h"] };

/** The property rows of each node form (`transform` ones first), following the `.grd` grammar. */
export const PROP_SPECS: Readonly<Record<NodeType, readonly PropSpec[]>> = {
  camera: [],
  group: [],
  rect: [AT, SIZE, { key: "fill", kind: "char", label: "fill" }],
  sprite: [AT, { key: "sprite", kind: "sprite", label: "sprite" }, { key: "frame", kind: "frame", label: "frame" }],
  nineslice: [AT, SIZE, { key: "sprite", kind: "sprite", label: "sprite" }, { key: "frame", kind: "frame", label: "frame" }],
  text: [AT, { key: "text", kind: "str", label: "text" }, { key: "color", kind: "char", label: "color" }, { key: "align", kind: "align", label: "align" }],
  progress: [{ key: "sprite", kind: "sprite", label: "fill sprite" }],
};

/** The rows of the Text section of a text node: its bitmap font and its whole-number glyph scale. */
export const TEXT_SPECS: readonly PropSpec[] = [
  { key: "font", kind: "font", label: "font" },
  { key: "size", kind: "textsize", label: "size" },
];

/** The smallest and largest glyph scale of a text node (`MAX_TEXT_SIZE` of the language). */
export const TEXT_SIZE_RANGE = { min: 1, max: MAX_TEXT_SIZE } as const;

/** The built-in font's name. It is what a text node with no `font=` draws with. */
export const DEFAULT_FONT = BUILTIN_FONT;

/** The fonts a text node can use: the built-in one first, then the ones the file declares. */
export function fontNames(file: FileNode): string[] {
  return [BUILTIN_FONT, ...file.decls.flatMap((d) => (d.kind === "font" ? [d.name] : []))];
}

/** The glyph scale shared by the text nodes (`1` when none writes `size=`), or `null` when they differ. */
export function sharedTextSize(nodes: readonly SceneNode[]): number | null {
  let value: number | undefined;
  for (const n of nodes) {
    const v = n.props.size;
    const s = v !== undefined && v.t === "num" ? v.v : 1;
    if (value === undefined) value = s;
    else if (value !== s) return null;
  }
  return value ?? 1;
}

/** Operations that set the glyph scale of every node. A scale of 1 is the default, so it removes `size=` from the file. */
export function setTextSizeOps(owner: string, nodes: readonly SceneNode[], size: number): Op[] {
  const s = Math.min(MAX_TEXT_SIZE, Math.max(1, Math.round(size)));
  const value: Value | null = s === 1 ? null : { t: "num", v: s };
  return nodes.map((n) => ({ t: "setProp", node: { owner, id: n.id } as NodeAddr, key: "size", value }));
}

/** The Look rows every node except the camera has: opacity (a 0..100% slider) and blend mode. */
export const LOOK_SPECS: readonly PropSpec[] = [
  { key: "opacity", kind: "opacity", label: "opacity" },
  { key: "blend", kind: "blend", label: "blend" },
];

/** The blend modes, `normal` (the default, written as no `blend=`) first. */
export const BLENDS: readonly string[] = BLEND_MODES;

/** The opacity shared by the nodes (`1` when none writes `opacity=`), or `null` when they differ. */
export function sharedOpacity(nodes: readonly SceneNode[]): number | null {
  let value: number | undefined;
  for (const n of nodes) {
    const v = n.props.opacity;
    const o = v !== undefined && v.t === "num" ? v.v : 1;
    if (value === undefined) value = o;
    else if (value !== o) return null;
  }
  return value ?? 1;
}

/** Operations that set the opacity (0..1, two decimals) of every node. 1 is the default, so it removes `opacity=`. */
export function setOpacityOps(owner: string, nodes: readonly SceneNode[], opacity: number): Op[] {
  const o = Math.round(Math.min(1, Math.max(0, opacity)) * 100) / 100;
  const value: Value | null = o === 1 ? null : { t: "num", v: o };
  return nodes.map((n) => ({ t: "setProp", node: { owner, id: n.id } as NodeAddr, key: "opacity", value }));
}

/** Operations that set the blend mode of every node. `normal` is the default, so it removes `blend=`. */
export function setBlendOps(owner: string, nodes: readonly SceneNode[], blend: string): Op[] {
  const value: Value | null = blend === "normal" || blend === "" ? null : { t: "ident", v: blend };
  return nodes.map((n) => ({ t: "setProp", node: { owner, id: n.id } as NodeAddr, key: "blend", value }));
}

/** The frame shared by the nodes (`0` when none writes `frame=`), or `null` when they differ. */
export function sharedFrame(nodes: readonly SceneNode[]): number | null {
  let value: number | undefined;
  for (const n of nodes) {
    const v = n.props.frame;
    const f = v !== undefined && v.t === "num" ? v.v : 0;
    if (value === undefined) value = f;
    else if (value !== f) return null;
  }
  return value ?? 0;
}

/** Operations that show frame `frame` on every node. Frame 0 is the default, so it removes `frame=`. */
export function setFrameOps(owner: string, nodes: readonly SceneNode[], frame: number): Op[] {
  const f = Math.max(0, Math.round(frame));
  const value: Value | null = f === 0 ? null : { t: "num", v: f };
  return nodes.map((n) => ({ t: "setProp", node: { owner, id: n.id } as NodeAddr, key: "frame", value }));
}

/** The sprite a node draws (its `sprite` prop, or for the `sprite id at` shorthand its id). */
export function spriteOfNode(node: SceneNode): string {
  const v = node.props.sprite;
  return v !== undefined && v.t === "ident" ? v.v : node.id;
}

/** The values `align` can take. */
export const ALIGNS: readonly string[] = ["left", "center", "right"];

/** The value of one axis of a vec property across nodes: the common number, or `null` when they differ (mixed). `0` when none has it. */
export function sharedAxis(nodes: readonly SceneNode[], key: string, axis: 0 | 1): number | null {
  let value: number | null | undefined;
  for (const n of nodes) {
    const v = n.props[key];
    const x = v !== undefined && v.t === "vec" ? (axis === 0 ? v.x : v.y) : 0;
    if (value === undefined) value = x;
    else if (value !== x) return null;
  }
  return value ?? 0;
}

/** Operations that set one axis of a vec property on every node, leaving the other axis as it is on each. */
export function setAxisOps(owner: string, nodes: readonly SceneNode[], key: string, axis: 0 | 1, n: number): Op[] {
  const ops: Op[] = [];
  for (const node of nodes) {
    const cur = node.props[key];
    const base = cur !== undefined && cur.t === "vec" ? cur : { t: "vec" as const, x: 0, y: 0 };
    const next: Value = axis === 0 ? { t: "vec", x: n, y: base.y } : { t: "vec", x: base.x, y: n };
    ops.push({ t: "setProp", node: { owner, id: node.id }, key, value: next });
  }
  return ops;
}

/** The text value of a `str`/`ident` property across nodes: the common value, `null` when they differ, `""` when none has it. */
export function sharedText(nodes: readonly SceneNode[], key: string): string | null {
  let value: string | undefined;
  for (const n of nodes) {
    const v = n.props[key];
    const s = v !== undefined && (v.t === "str" || v.t === "ident") ? v.v : "";
    if (value === undefined) value = s;
    else if (value !== s) return null;
  }
  return value ?? "";
}

/** Operations that set a `str` or `ident` property on every node (an empty `align` or `color` removes it). */
export function setTextOps(owner: string, nodes: readonly SceneNode[], key: string, kind: PropKind, text: string): Op[] {
  const clear = (text === "" || (kind === "font" && text === BUILTIN_FONT)) && (kind === "align" || kind === "char" || kind === "font");
  const value: Value | null = clear ? null : kind === "str" ? { t: "str", v: text } : { t: "ident", v: text };
  return nodes.map((n) => ({ t: "setProp", node: { owner, id: n.id } as NodeAddr, key, value }));
}

/**
 * Parses a binding expression typed in the inspector, by parsing a one-node file that holds it (the language has no
 * separate expression entry point, and this uses its real grammar). Returns the expression, or the first error.
 *
 * @example
 * parseBind("progress", "Player.hp / 100"); // { ok: true, expr }
 */
export function parseBind(nodeType: "text" | "progress", text: string): { ok: true; expr: Expr } | { ok: false; message: string } {
  const head = nodeType === "progress" ? "progress p: s" : "text p";
  const src = `griddle 1\nartboard A 1x1 {\n  ${head} bind ${text.replace(/\n/g, " ")}\n}\n`;
  const { file, diagnostics } = parse(src);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (hasErrors(diagnostics)) return { ok: false, message: errors[0]?.message ?? "not a valid expression" };
  const board = file.decls.find((d) => d.kind === "artboard");
  const node = board !== undefined && board.kind === "artboard" ? board.nodes[0] : undefined;
  if (node === undefined || node.bind === null) return { ok: false, message: "not a valid expression" };
  return { ok: true, expr: node.bind };
}

/** The binding as text for the input. */
export function bindText(node: SceneNode): string {
  return node.bind === null ? "" : printExpr(node.bind);
}

/** The palette that colors the artboard: the palette of the first sprite that names one, else the first palette. */
export function activePalette(file: FileNode): PaletteNode | null {
  for (const d of file.decls) {
    if (d.kind === "sprite" && d.palette !== null) {
      const p = file.decls.find((x) => x.kind === "palette" && x.name === d.palette);
      if (p !== undefined && p.kind === "palette") return p;
    }
  }
  const first = file.decls.find((d) => d.kind === "palette");
  return first !== undefined && first.kind === "palette" ? first : null;
}

/** A palette swatch: a character, its CSS color (`null` for transparent) and its name for assistive technology. */
export interface Swatch {
  char: string;
  color: string | null;
}

/** The characters and colors of the active palette. */
export function swatchesOf(file: FileNode): Swatch[] {
  const p = activePalette(file);
  return p === null ? [] : p.entries.map((e) => ({ char: e.char, color: e.color === "transparent" ? null : e.color }));
}

/** The names of the sprites of the file. */
export function spriteNames(file: FileNode): string[] {
  return file.decls.flatMap((d) => (d.kind === "sprite" ? [d.name] : []));
}

/** The names of the prefabs of the file. */
export function prefabNames(file: FileNode): string[] {
  return file.decls.flatMap((d) => (d.kind === "prefab" ? [d.name] : []));
}

/** The names of the view models of the file. */
export function viewModelNames(file: FileNode): string[] {
  return file.decls.flatMap((d) => (d.kind === "viewmodel" ? [d.name] : []));
}

/** The ids of every node of an owner. */
export function nodeIdsOf(file: FileNode, owner: string): string[] {
  const o = file.decls.find((d) => (d.kind === "artboard" || d.kind === "prefab") && d.name === owner);
  const out: string[] = [];
  const visit = (nodes: readonly SceneNode[]): void => {
    for (const n of nodes) {
      out.push(n.id);
      visit(n.children);
    }
  };
  if (o !== undefined && (o.kind === "artboard" || o.kind === "prefab")) visit(o.kind === "artboard" ? o.nodes : o.children);
  return out;
}

/** A palette preset: a name and the color of each palette character (`null` is transparent). */
export interface PalettePresetDef {
  name: string;
  label: string;
  colors: Readonly<Record<string, string | null>>;
}

/** The presets of the design mockup. "artboard" (the file's own colors) is not listed: it is the absence of a preset. */
export const PALETTE_PRESETS: readonly PalettePresetDef[] = [
  { name: "dusk", label: "dusk", colors: { ".": null, k: "#120e1e", s: "#2b2140", n: "#4a2f5e", p: "#7a2f5e", w: "#f2e3d0", g: "#6fbf8f", r: "#d9455b", y: "#f2a65a", c: "#9ad1d4" } },
  { name: "swamp", label: "swamp", colors: { ".": null, k: "#0f1a14", s: "#1f3326", n: "#24402f", p: "#3d2b1f", w: "#e8f0c8", g: "#7fbf3f", r: "#c0583a", y: "#d9c35a", c: "#6fc0a8" } },
  { name: "moss_mono", label: "moss mono", colors: { ".": null, k: "#0b0f0b", s: "#2f3a2f", n: "#2f3a2f", p: "#2f3a2f", w: "#e6efe6", g: "#9fb59f", r: "#5f735f", y: "#c7d6c7", c: "#9fb59f" } },
];

/**
 * The preset `name` as the renderer takes it: for every palette of the file, the preset's color for each of its characters
 * that the preset knows. `null` when there is no such preset.
 */
export function presetFor(file: FileNode, name: string): Readonly<Record<string, Readonly<Record<string, string>>>> | null {
  const def = PALETTE_PRESETS.find((p) => p.name === name);
  if (def === undefined) return null;
  const out: Record<string, Record<string, string>> = {};
  for (const d of file.decls) {
    if (d.kind !== "palette") continue;
    const colors: Record<string, string> = {};
    for (const e of d.entries) {
      const c = def.colors[e.char];
      if (typeof c === "string") colors[e.char] = c;
    }
    out[d.name] = colors;
  }
  return out;
}
