/**
 * Renaming a component class (spec `editor-scripts`, R2.4): when a script's class gets a new name, the `.grd` files that name the
 * old one can be updated in one step. Pure functions over the AST.
 */
import type { ComponentNode, FileNode, SceneNode } from "@griddle/lang";

const mapNodes = (nodes: readonly SceneNode[], f: (c: ComponentNode) => ComponentNode): SceneNode[] =>
  nodes.map((n) => ({ ...n, components: n.components.map(f), children: mapNodes(n.children, f) }));

/** How many component blocks of `type` the file has (on nodes of artboards and prefabs). */
export function countComponentRefs(file: FileNode, type: string): number {
  let n = 0;
  const visit = (nodes: readonly SceneNode[]): void => {
    for (const node of nodes) {
      for (const c of node.components) if (c.type === type) n++;
      visit(node.children);
    }
  };
  for (const d of file.decls) {
    if (d.kind === "artboard") visit(d.nodes);
    else if (d.kind === "prefab") {
      for (const c of d.components) if (c.type === type) n++;
      visit(d.children);
    }
  }
  return n;
}

/**
 * The file with every component block of type `from` renamed to `to`. Fields, `disabled` and comments are kept. The same
 * object comes back when nothing refers to `from`.
 *
 * @example
 * renameComponent(file, "Pickup", "Collectable");
 */
export function renameComponent(file: FileNode, from: string, to: string): FileNode {
  if (from === to || countComponentRefs(file, from) === 0) return file;
  const rename = (c: ComponentNode): ComponentNode => (c.type === from ? { ...c, type: to } : c);
  return {
    ...file,
    decls: file.decls.map((d) => {
      if (d.kind === "artboard") return { ...d, nodes: mapNodes(d.nodes, rename) };
      if (d.kind === "prefab") return { ...d, components: d.components.map(rename), children: mapNodes(d.children, rename) };
      return d;
    }),
  };
}
