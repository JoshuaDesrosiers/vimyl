/**
 * Read-only lookups over the `.grd` AST, and the immutable list updates the operations are built from.
 * Every update returns a new object along the changed path and shares everything else, so a signal holding
 * the file changes identity only where something changed and `computed` slices stay equal when untouched.
 */
import type { ArtboardNode, ComponentNode, DeclNode, FileNode, PrefabNode, SceneNode, ViewModelNode } from "@griddle/lang";

/** An artboard or a prefab: something that owns a tree of nodes. */
export type Owner = ArtboardNode | PrefabNode;

/** The address of a node: the owner (artboard or prefab name) and the node id. */
export interface NodeAddr {
  owner: string;
  id: string;
}

/** The address of a component: on a node, or (with `id: null`) on the root of a prefab. `index` is its position in the list. */
export interface CompAddr {
  owner: string;
  id: string | null;
  index: number;
}

/** The owner declaration called `name`, or `null`. Artboards and prefabs share one namespace here; artboards win. */
export function findOwner(file: FileNode, name: string): Owner | null {
  let prefab: PrefabNode | null = null;
  for (const d of file.decls) {
    if (d.kind === "artboard" && d.name === name) return d;
    if (d.kind === "prefab" && d.name === name) prefab = d;
  }
  return prefab;
}

/** Index in `file.decls` of the owner called `name`. */
export function ownerIndex(file: FileNode, name: string): number {
  let at = -1;
  for (let i = 0; i < file.decls.length; i++) {
    const d = file.decls[i]!;
    if ((d.kind === "artboard" || d.kind === "prefab") && d.name === name) {
      if (d.kind === "artboard") return i;
      at = i;
    }
  }
  return at;
}

/** The top-level nodes of an owner. */
export function rootsOf(owner: Owner): readonly SceneNode[] {
  return owner.kind === "artboard" ? owner.nodes : owner.children;
}

/** `owner` with its top-level nodes replaced. */
export function withRoots(owner: Owner, nodes: SceneNode[]): Owner {
  return owner.kind === "artboard" ? { ...owner, nodes } : { ...owner, children: nodes };
}

/** `file` with the declaration at `index` replaced. */
export function withDecl(file: FileNode, index: number, decl: DeclNode): FileNode {
  const decls = file.decls.slice();
  decls[index] = decl;
  return { ...file, decls };
}

/** The node `id` under `nodes` (depth first), or `null`. */
export function findIn(nodes: readonly SceneNode[], id: string): SceneNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const inner = findIn(n.children, id);
    if (inner !== null) return inner;
  }
  return null;
}

/** The node at `addr`, or `null`. */
export function findNode(file: FileNode, addr: NodeAddr): SceneNode | null {
  const o = findOwner(file, addr.owner);
  return o === null ? null : findIn(rootsOf(o), addr.id);
}

/** Where a node sits: its parent (`null` at the top level), its index among the siblings, and the node. */
export interface Placement {
  parent: SceneNode | null;
  index: number;
  node: SceneNode;
}

/** Finds where `id` sits under `nodes`. */
export function placementIn(nodes: readonly SceneNode[], id: string, parent: SceneNode | null = null): Placement | null {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (n.id === id) return { parent, index: i, node: n };
    const inner = placementIn(n.children, id, n);
    if (inner !== null) return inner;
  }
  return null;
}

/** Calls `fn` for every node under `nodes`, parents before children, with its depth. */
export function walk(nodes: readonly SceneNode[], fn: (node: SceneNode, parent: SceneNode | null, depth: number) => void, parent: SceneNode | null = null, depth = 0): void {
  for (const n of nodes) {
    fn(n, parent, depth);
    walk(n.children, fn, n, depth + 1);
  }
}

/** Every node id in the file, in every artboard and prefab. */
export function allNodeIds(file: FileNode): Set<string> {
  const ids = new Set<string>();
  for (const d of file.decls) {
    if (d.kind === "artboard") walk(d.nodes, (n) => ids.add(n.id));
    else if (d.kind === "prefab") walk(d.children, (n) => ids.add(n.id));
  }
  return ids;
}

/** Every declaration name (sprites, palettes, view models, prefabs, ...) plus every node id: names a new one must not reuse. */
export function takenNames(file: FileNode): Set<string> {
  const taken = allNodeIds(file);
  for (const d of file.decls) if ("name" in d) taken.add(d.name);
  return taken;
}

/**
 * A name based on `base` that is not in `taken`: `base`, then `base_2`, `base_3`, ...
 *
 * @example
 * uniqueName("ghost", new Set(["ghost"])); // "ghost_2"
 */
export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  const stem = base.replace(/_\d+$/, "");
  for (let i = 2; ; i++) {
    const candidate = `${stem}_${i}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Whether `id` is `of` itself or one of its descendants. */
export function isWithin(of: SceneNode, id: string): boolean {
  return of.id === id || findIn(of.children, id) !== null;
}

/** Replaces the node `id` under `nodes` with `fn(node)`. Returns the new list, or `null` when the node is not there. */
export function mapNode(nodes: readonly SceneNode[], id: string, fn: (n: SceneNode) => SceneNode): SceneNode[] | null {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (n.id === id) {
      const out = nodes.slice();
      out[i] = fn(n);
      return out;
    }
    const inner = mapNode(n.children, id, fn);
    if (inner !== null) {
      const out = nodes.slice();
      out[i] = { ...n, children: inner };
      return out;
    }
  }
  return null;
}

/** Removes the node `id` under `nodes`. Returns the new list and where the node was, or `null`. */
export function removeNode(nodes: readonly SceneNode[], id: string): { nodes: SceneNode[]; removed: SceneNode; parent: string | null; index: number } | null {
  const at = placementIn(nodes, id);
  if (at === null) return null;
  const parentId = at.parent === null ? null : at.parent.id;
  if (parentId === null) {
    const out = nodes.slice();
    out.splice(at.index, 1);
    return { nodes: out, removed: at.node, parent: null, index: at.index };
  }
  const updated = mapNode(nodes, parentId, (p) => {
    const children = p.children.slice();
    children.splice(at.index, 1);
    return { ...p, children };
  });
  return updated === null ? null : { nodes: updated, removed: at.node, parent: parentId, index: at.index };
}

/** Inserts `node` into the children of `parentId` (`null` is the top level) at `index` (clamped). Returns the new list or `null` when the parent is missing. */
export function insertNode(nodes: readonly SceneNode[], parentId: string | null, index: number, node: SceneNode): SceneNode[] | null {
  if (parentId === null) {
    const out = nodes.slice();
    out.splice(Math.max(0, Math.min(index, out.length)), 0, node);
    return out;
  }
  return mapNode(nodes, parentId, (p) => {
    const children = p.children.slice();
    children.splice(Math.max(0, Math.min(index, children.length)), 0, node);
    return { ...p, children };
  });
}

/** The components list of a node, or of the prefab root when `id` is `null`. */
export function componentsAt(file: FileNode, owner: string, id: string | null): readonly ComponentNode[] | null {
  const o = findOwner(file, owner);
  if (o === null) return null;
  if (id === null) return o.kind === "prefab" ? o.components : null;
  const n = findIn(rootsOf(o), id);
  return n === null ? null : n.components;
}

/** The component at `addr`, or `null`. */
export function componentAt(file: FileNode, addr: CompAddr): ComponentNode | null {
  return componentsAt(file, addr.owner, addr.id)?.[addr.index] ?? null;
}

/** Replaces the components list of the node (or prefab root) at `owner`/`id`. Returns the new file, or `null` when the target is missing. */
export function withComponents(file: FileNode, owner: string, id: string | null, components: ComponentNode[]): FileNode | null {
  const at = ownerIndex(file, owner);
  const o = at < 0 ? null : (file.decls[at] as Owner);
  if (o === null) return null;
  if (id === null) return o.kind === "prefab" ? withDecl(file, at, { ...o, components }) : null;
  const roots = mapNode(rootsOf(o), id, (n) => ({ ...n, components }));
  return roots === null ? null : withDecl(file, at, withRoots(o, roots));
}

/** The view model called `name`, or `null`. */
export function findViewModel(file: FileNode, name: string): { decl: ViewModelNode; index: number } | null {
  for (let i = 0; i < file.decls.length; i++) {
    const d = file.decls[i]!;
    if (d.kind === "viewmodel" && d.name === name) return { decl: d, index: i };
  }
  return null;
}

/** Deep copy of a node subtree with fresh ids (`taken` is extended with the new ids). Components and props are copied by value. */
export function cloneSubtree(node: SceneNode, taken: Set<string>): SceneNode {
  const id = uniqueName(node.id, taken);
  taken.add(id);
  return {
    ...node,
    id,
    props: { ...node.props },
    components: node.components.map((c) => ({ ...c, fields: c.fields.map((f) => ({ ...f })) })),
    children: node.children.map((c) => cloneSubtree(c, taken)),
  };
}
