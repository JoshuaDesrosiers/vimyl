/**
 * The logic of the hierarchy panel, as pure functions over the AST: the visible rows, what a drop or an Alt+arrow
 * means, and the operations for add, duplicate, delete and create-prefab. The component only renders rows and
 * turns events into these calls.
 */
import { ZERO_SPAN, type DeclNode, type FileNode, type PrefabNode, type SceneNode } from "@griddle/lang";
import { applyOp, newNode, type Op } from "../model/ops";
import { cloneSubtree, findIn, findNode, findOwner, isWithin, ownerIndex, placementIn, rootsOf, takenNames, uniqueName, type Owner } from "../model/tree";

/** The id of the row that stands for the artboard or prefab itself. */
export const ROOT_ID = "__root__";

/** One visible row. */
export interface HRow {
  /** The node id, or {@link ROOT_ID}. */
  id: string;
  kind: "root" | "node";
  node: SceneNode | null;
  depth: number;
  expandable: boolean;
  expanded: boolean;
  /** Parent row's id (`ROOT_ID` for top-level nodes), or `null` for the root row. */
  parent: string | null;
  posInSet: number;
  setSize: number;
}

/**
 * The rows of the tree of `owner`: the root row, then every node whose ancestors are all expanded, in document order.
 * `collapsed` holds the ids of collapsed nodes (everything is expanded by default).
 *
 * @example
 * const rows = flattenRows(file, "Hud", new Set(["entities"]));
 */
export function flattenRows(file: FileNode, owner: string, collapsed: ReadonlySet<string>): HRow[] {
  const o = findOwner(file, owner);
  if (o === null) return [];
  // The artboard (or prefab) row collapses like any node: its id in `collapsed` hides every row under it.
  const roots = rootsOf(o);
  const rootOpen = roots.length > 0 && !collapsed.has(ROOT_ID);
  const rows: HRow[] = [{ id: ROOT_ID, kind: "root", node: null, depth: 0, expandable: roots.length > 0, expanded: rootOpen, parent: null, posInSet: 1, setSize: 1 }];
  const visit = (nodes: readonly SceneNode[], depth: number, parent: string): void => {
    nodes.forEach((n, i) => {
      const expandable = n.children.length > 0;
      const expanded = expandable && !collapsed.has(n.id);
      rows.push({ id: n.id, kind: "node", node: n, depth, expandable, expanded, parent, posInSet: i + 1, setSize: nodes.length });
      if (expanded) visit(n.children, depth + 1, n.id);
    });
  };
  if (rootOpen) visit(roots, 1, ROOT_ID);
  return rows;
}

/** How many nodes the owner has, at any depth. */
export function countNodes(file: FileNode, owner: string): number {
  const o = findOwner(file, owner);
  if (o === null) return 0;
  let n = 0;
  const visit = (nodes: readonly SceneNode[]): void => {
    for (const x of nodes) {
      n++;
      visit(x.children);
    }
  };
  visit(rootsOf(o));
  return n;
}

/** The single-letter icon of a node type (a text glyph with a `title`, so the type never relies on color). */
export function nodeGlyph(type: SceneNode["nodeType"]): string {
  switch (type) {
    case "camera":
      return "C";
    case "rect":
      return "R";
    case "sprite":
      return "S";
    case "nineslice":
      return "N";
    case "text":
      return "T";
    case "progress":
      return "P";
    case "group":
      return "G";
  }
}

/** Frames of the sprite a node draws (1 when it is not a sprite or has one frame). */
export function frameCount(file: FileNode, node: SceneNode): number {
  const name = node.props.sprite;
  if (name === undefined || name.t !== "ident") return 1;
  const s = file.decls.find((d) => d.kind === "sprite" && d.name === name.v);
  return s !== undefined && s.kind === "sprite" ? s.frames.length : 1;
}

/** Whether a node id is acceptable: a `snake_case` identifier that no node of the file uses. `current` is exempt (a rename to itself). */
export function validateNodeId(file: FileNode, id: string, current?: string): string | null {
  if (!/^[a-z][a-z0-9_]*$/.test(id)) return "use snake_case: lowercase letters, digits and underscores, starting with a letter";
  if (id !== current && takenNames(file).has(id)) return `\`${id}\` is already used`;
  return null;
}

/** Where a dragged row lands relative to the row it is dropped on. */
export type DropPosition = "before" | "after" | "into";

/**
 * Which part of the row the pointer is over: the upper quarter is "before", the lower quarter "after", the rest "into".
 * A row that cannot take children only offers before and after.
 */
export function dropPosition(offsetY: number, height: number, canInto: boolean): DropPosition {
  const r = height <= 0 ? 0.5 : offsetY / height;
  if (r < 0.25) return "before";
  if (r > 0.75) return "after";
  return canInto ? "into" : r < 0.5 ? "before" : "after";
}

/** The ids of the nodes in `ids` that are not inside another node of `ids`, in document order. */
export function topmost(owner: Owner, ids: readonly string[]): string[] {
  const set = new Set(ids);
  const out: string[] = [];
  const visit = (nodes: readonly SceneNode[], insideSelected: boolean): void => {
    for (const n of nodes) {
      const sel = set.has(n.id);
      if (sel && !insideSelected) out.push(n.id);
      visit(n.children, insideSelected || sel);
    }
  };
  visit(rootsOf(owner), false);
  return out;
}

/**
 * The operations that move `ids` onto `target` at `position`. The root row accepts only "into" (the end of the top level).
 * Returns `null` when the move is not allowed (into itself or a descendant, a missing node) or would change nothing.
 * The operations are valid applied in order, one after the other.
 *
 * @example
 * const ops = planMove(file, "Hud", ["ghost"], "entities", "into");
 */
export function planMove(file: FileNode, ownerName: string, ids: readonly string[], target: string, position: DropPosition): Op[] | null {
  const owner = findOwner(file, ownerName);
  if (owner === null) return null;
  const moving = topmost(owner, ids);
  if (moving.length === 0) return null;
  for (const id of moving) {
    const n = findIn(rootsOf(owner), id);
    if (n === null) return null;
    if (target !== ROOT_ID && isWithin(n, target)) return null;
  }
  if (target === ROOT_ID && position !== "into") return null;
  const ops: Op[] = [];
  let cur = file;
  for (const id of moving) {
    const o = findOwner(cur, ownerName)!;
    let parent: string | null;
    let index: number;
    if (target === ROOT_ID) {
      parent = null;
      index = rootsOf(o).length - (placementIn(rootsOf(o), id)?.parent === null ? 1 : 0);
    } else if (position === "into") {
      parent = target;
      const t = findIn(rootsOf(o), target)!;
      index = t.children.length - (t.children.some((c) => c.id === id) ? 1 : 0);
    } else {
      const at = placementIn(rootsOf(o), target);
      if (at === null) return null;
      parent = at.parent === null ? null : at.parent.id;
      const siblings = at.parent === null ? rootsOf(o) : at.parent.children;
      const without = siblings.filter((s) => s.id !== id);
      const t = without.findIndex((s) => s.id === target);
      index = position === "before" ? t : t + 1;
    }
    const op: Op = { t: "moveNode", node: { owner: ownerName, id }, parent, index };
    const r = applyOp(cur, op);
    if (r === null) continue;
    cur = r.file;
    ops.push(op);
    // The next dragged node goes after this one when dropping before/after, keeping their order.
    if (position !== "into" && target !== ROOT_ID) {
      // Re-anchor: following nodes are placed after the one just moved.
      target = id;
      position = "after";
    }
  }
  return ops.length === 0 ? null : ops;
}

/**
 * The operations for Alt+Up / Alt+Down / Alt+Left / Alt+Right on one node:
 * Up and Down swap it with its sibling, Right makes it the last child of its previous sibling (indent),
 * Left moves it out to just after its parent (outdent). `null` when there is nowhere to go.
 */
export function planKeyMove(file: FileNode, ownerName: string, id: string, key: "up" | "down" | "indent" | "outdent"): Op[] | null {
  const o = findOwner(file, ownerName);
  if (o === null) return null;
  const at = placementIn(rootsOf(o), id);
  if (at === null) return null;
  const siblings = at.parent === null ? rootsOf(o) : at.parent.children;
  const parent = at.parent === null ? null : at.parent.id;
  switch (key) {
    case "up":
      return at.index === 0 ? null : [{ t: "moveNode", node: { owner: ownerName, id }, parent, index: at.index - 1 }];
    case "down":
      return at.index >= siblings.length - 1 ? null : [{ t: "moveNode", node: { owner: ownerName, id }, parent, index: at.index + 1 }];
    case "indent": {
      const prev = siblings[at.index - 1];
      return prev === undefined ? null : [{ t: "moveNode", node: { owner: ownerName, id }, parent: prev.id, index: prev.children.length }];
    }
    case "outdent": {
      if (at.parent === null) return null;
      const up = placementIn(rootsOf(o), at.parent.id);
      if (up === null) return null;
      return [{ t: "moveNode", node: { owner: ownerName, id }, parent: up.parent === null ? null : up.parent.id, index: up.index + 1 }];
    }
  }
}

/** The node forms the context menu can add. */
export const ADDABLE: readonly SceneNode["nodeType"][] = ["rect", "sprite", "nineslice", "text", "progress", "group"];

function firstSprite(file: FileNode): string | null {
  const s = file.decls.find((d) => d.kind === "sprite");
  return s !== undefined && s.kind === "sprite" ? s.name : null;
}

/** Why a node form cannot be added to this file (it needs a sprite or a nine-slice rule that does not exist), or `null`. */
export function cannotAdd(file: FileNode, type: SceneNode["nodeType"]): string | null {
  if ((type === "sprite" || type === "progress") && firstSprite(file) === null) return "the file has no sprite yet";
  if (type === "nineslice" && !file.decls.some((d) => d.kind === "nineslice")) return "the file has no nine-slice rule yet";
  return null;
}

/**
 * The operation that adds a new node of `type` as the last child of `parent` (`null`: the top level).
 * Returns `null` when the type cannot be added (see {@link cannotAdd}).
 */
export function planAddNode(file: FileNode, ownerName: string, parent: string | null, type: SceneNode["nodeType"]): { op: Op; id: string } | null {
  const o = findOwner(file, ownerName);
  if (o === null || cannotAdd(file, type) !== null) return null;
  const id = uniqueName(type === "nineslice" ? "panel" : type, takenNames(file));
  const extra: Record<string, import("@griddle/lang").Value> = {};
  if (type === "sprite" || type === "progress") extra.sprite = { t: "ident", v: firstSprite(file)! };
  if (type === "nineslice") {
    const rule = file.decls.find((d) => d.kind === "nineslice");
    extra.sprite = { t: "ident", v: rule !== undefined && rule.kind === "nineslice" ? rule.sprite : firstSprite(file)! };
    extra.size = { t: "vec", x: 24, y: 16 };
  }
  const node = newNode(type, id, extra);
  if (type === "progress") node.bind = { kind: "num", value: 1, span: ZERO_SPAN };
  const parentNode = parent === null ? null : findIn(rootsOf(o), parent);
  const index = parentNode === null ? rootsOf(o).length : parentNode.children.length;
  return { op: { t: "insertNode", owner: ownerName, parent: parentNode === null ? null : parent, index, node }, id };
}

/** The operations that duplicate each of `ids` (not those inside another) right after the original, with fresh ids. Returns the new ids too. */
export function planDuplicate(file: FileNode, ownerName: string, ids: readonly string[]): { ops: Op[]; newIds: string[] } | null {
  const o = findOwner(file, ownerName);
  if (o === null) return null;
  const taken = takenNames(file);
  const ops: Op[] = [];
  const newIds: string[] = [];
  // Later duplicates shift the indices of nothing before them, so process in reverse document order and index from the original file.
  const list = topmost(o, ids);
  for (const id of list.slice().reverse()) {
    const at = placementIn(rootsOf(o), id);
    if (at === null) continue;
    const copy = cloneSubtree(at.node, taken);
    newIds.unshift(copy.id);
    ops.push({ t: "insertNode", owner: ownerName, parent: at.parent === null ? null : at.parent.id, index: at.index + 1, node: copy });
  }
  return ops.length === 0 ? null : { ops, newIds };
}

/** The operations that delete `ids` (the topmost ones; their descendants go with them). */
export function planDelete(file: FileNode, ownerName: string, ids: readonly string[]): Op[] | null {
  const o = findOwner(file, ownerName);
  if (o === null) return null;
  const ops: Op[] = topmost(o, ids)
    .reverse()
    .map((id) => ({ t: "removeNode", node: { owner: ownerName, id } }));
  return ops.length === 0 ? null : ops;
}

const pascal = (s: string): string => s.replace(/(^|_)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase());

/**
 * The operation that creates a prefab from a node: its components and children move into a new `prefab` declaration
 * (named after the node in PascalCase) that is added after the last prefab. The node itself stays in the scene.
 * Returns `null` when the node is missing or the file has no sprite for the prefab to name.
 */
export function planCreatePrefab(file: FileNode, ownerName: string, id: string): { op: Op; name: string } | null {
  const n = findNode(file, { owner: ownerName, id });
  if (n === null) return null;
  const sprite = n.props.sprite?.t === "ident" ? n.props.sprite.v : firstSprite(file);
  if (sprite === null) return null;
  const name = uniqueName(pascal(n.id), takenNames(file));
  const prefab: PrefabNode = { kind: "prefab", name, sprite, components: n.components, children: n.children, span: ZERO_SPAN, comments: [], trailingComments: [] };
  let at = file.decls.length;
  for (let i = file.decls.length - 1; i >= 0; i--) {
    const d: DeclNode = file.decls[i]!;
    if (d.kind === "prefab") {
      at = i + 1;
      break;
    }
  }
  if (at === file.decls.length && ownerIndex(file, ownerName) >= 0) at = Math.max(at, ownerIndex(file, ownerName) + 1);
  return { op: { t: "insertDecl", index: at, decl: prefab }, name };
}
