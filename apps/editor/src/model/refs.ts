/**
 * Reference-aware renames. A view model property is referenced by binding expressions, machine conditions and
 * machine `on` triggers; a node id by timeline tracks, machine `node.hovered` conditions and node-typed
 * component fields. Each function returns a new file, sharing every part it did not touch.
 */
import { NODE_INPUTS, type ComponentNode, type Expr, type FileNode, type MachineNode, type PathExprNode, type SceneNode, type SchemaRegistry, type TemplatePart, type TransitionNode, type Value } from "@griddle/lang";

/** Rewrites each path of an expression with `fn` (which returns the same path when nothing changes). Shares unchanged parts. */
export function mapPaths(e: Expr, fn: (p: PathExprNode) => PathExprNode): Expr {
  switch (e.kind) {
    case "path": {
      return fn(e);
    }
    case "unary": {
      const operand = mapPaths(e.operand, fn);
      return operand === e.operand ? e : { ...e, operand };
    }
    case "binary": {
      const left = mapPaths(e.left, fn);
      const right = mapPaths(e.right, fn);
      return left === e.left && right === e.right ? e : { ...e, left, right };
    }
    case "template": {
      let changed = false;
      const parts: TemplatePart[] = e.parts.map((p) => {
        if (p.kind === "text") return p;
        const path = fn(p.path);
        if (path === p.path) return p;
        changed = true;
        return { kind: "path", path };
      });
      return changed ? { ...e, parts } : e;
    }
    default:
      return e;
  }
}

/** Calls `fn` for every path of an expression. */
export function eachPath(e: Expr, fn: (p: PathExprNode) => void): void {
  mapPaths(e, (p) => {
    fn(p);
    return p;
  });
}

function mapNodesDeep(nodes: SceneNode[], fn: (n: SceneNode) => SceneNode): SceneNode[] {
  let changed = false;
  const out = nodes.map((n) => {
    const children = mapNodesDeep(n.children, fn);
    const base = children === n.children ? n : { ...n, children };
    const mapped = fn(base);
    if (mapped !== n) changed = true;
    return mapped;
  });
  return changed ? out : nodes;
}

function mapTransitions(m: MachineNode, fn: (t: TransitionNode) => TransitionNode): MachineNode {
  let changed = false;
  const transitions = m.transitions.map((t) => {
    const next = fn(t);
    if (next !== t) changed = true;
    return next;
  });
  return changed ? { ...m, transitions } : m;
}

function mapFile(file: FileNode, fn: (d: FileNode["decls"][number]) => FileNode["decls"][number]): FileNode {
  let changed = false;
  const decls = file.decls.map((d) => {
    const next = fn(d);
    if (next !== d) changed = true;
    return next;
  });
  return changed ? { ...file, decls } : file;
}

const isVm = (file: FileNode, name: string): boolean => file.decls.some((d) => d.kind === "viewmodel" && d.name === name);

/**
 * Renames the property `from` of view model `vm` to `to` in the declaration and in every reference.
 * Returns the file unchanged when `vm` has no property `from` or already has one called `to`.
 *
 * @example
 * const next = renameViewModelProp(file, "Player", "hp", "health");
 */
export function renameViewModelProp(file: FileNode, vm: string, from: string, to: string): FileNode {
  const decl = file.decls.find((d) => d.kind === "viewmodel" && d.name === vm);
  if (decl === undefined || decl.kind !== "viewmodel") return file;
  if (!decl.props.some((p) => p.name === from) || decl.props.some((p) => p.name === to)) return file;
  const path = (p: PathExprNode): PathExprNode => (p.segments.length >= 2 && p.segments[0] === vm && p.segments[1] === from ? { ...p, segments: [vm, to, ...p.segments.slice(2)] } : p);
  const expr = (e: Expr): Expr => mapPaths(e, path);
  const node = (n: SceneNode): SceneNode => {
    if (n.bind === null) return n;
    const bind = expr(n.bind);
    return bind === n.bind ? n : { ...n, bind };
  };
  return mapFile(file, (d) => {
    switch (d.kind) {
      case "viewmodel":
        return d === decl ? { ...d, props: d.props.map((p) => (p.name === from ? { ...p, name: to } : p)) } : d;
      case "artboard": {
        const nodes = mapNodesDeep(d.nodes, node);
        return nodes === d.nodes ? d : { ...d, nodes };
      }
      case "prefab": {
        const children = mapNodesDeep(d.children, node);
        return children === d.children ? d : { ...d, children };
      }
      case "machine":
        return mapTransitions(d, (t) => {
          if (t.trigger.kind === "when") {
            const e = expr(t.trigger.expr);
            return e === t.trigger.expr ? t : { ...t, trigger: { kind: "when", expr: e } };
          }
          if (t.trigger.kind === "on") {
            const p = path(t.trigger.path);
            return p === t.trigger.path ? t : { ...t, trigger: { kind: "on", path: p } };
          }
          return t;
        });
      default:
        return d;
    }
  });
}

/** Where a view model property is used: how many binding expressions, machine conditions and triggers mention it. */
export function viewModelPropUsages(file: FileNode, vm: string, prop: string): number {
  let n = 0;
  const count = (p: PathExprNode): void => {
    if (p.segments[0] === vm && p.segments[1] === prop) n++;
  };
  const node = (nn: SceneNode): SceneNode => {
    if (nn.bind !== null) eachPath(nn.bind, count);
    return nn;
  };
  for (const d of file.decls) {
    if (d.kind === "artboard") mapNodesDeep(d.nodes, node);
    else if (d.kind === "prefab") mapNodesDeep(d.children, node);
    else if (d.kind === "machine") {
      for (const t of d.transitions) {
        if (t.trigger.kind === "when") eachPath(t.trigger.expr, count);
        else if (t.trigger.kind === "on") count(t.trigger.path);
      }
    }
  }
  return n;
}

function renameInValue(v: Value, from: string, to: string): Value {
  if (v.t === "ident" && v.v === from) return { t: "ident", v: to };
  if (v.t === "list") {
    let changed = false;
    const items = v.items.map((i) => {
      const r = renameInValue(i, from, to);
      if (r !== i) changed = true;
      return r;
    });
    return changed ? { t: "list", items } : v;
  }
  return v;
}

function renameInComponents(components: ComponentNode[], from: string, to: string, registry: SchemaRegistry): ComponentNode[] {
  let changed = false;
  const out = components.map((c) => {
    const schema = registry.get(c.type);
    if (schema === undefined) return c;
    let cChanged = false;
    const fields = c.fields.map((f) => {
      const fs = schema.fields.find((s) => s.key === f.key);
      if (fs === undefined) return f;
      const nodeLike = fs.type === "node" || (fs.type === "list" && fs.of === "node");
      if (!nodeLike) return f;
      const value = renameInValue(f.value, from, to);
      if (value === f.value) return f;
      cChanged = true;
      return { ...f, value };
    });
    if (!cChanged) return c;
    changed = true;
    return { ...c, fields };
  });
  return changed ? out : components;
}

/**
 * Renames node `from` to `to` inside the owner `owner` and in every reference: timeline tracks, `node.hovered`-style machine
 * conditions and node-typed component fields (needs `registry` to know which fields are node references).
 * Returns the file unchanged when `from` does not exist or `to` is already a node id of the file.
 *
 * @example
 * const next = renameNodeId(file, "Hud", "ghost", "boo", registry);
 */
export function renameNodeId(file: FileNode, owner: string, from: string, to: string, registry: SchemaRegistry): FileNode {
  if (from === to) return file;
  let exists = false;
  let clash = false;
  for (const d of file.decls) {
    const roots = d.kind === "artboard" ? d.nodes : d.kind === "prefab" ? d.children : null;
    if (roots === null) continue;
    const visit = (nodes: readonly SceneNode[]): void => {
      for (const n of nodes) {
        if (n.id === to) clash = true;
        if (n.id === from && (d.kind === "artboard" || d.kind === "prefab") && d.name === owner) exists = true;
        visit(n.children);
      }
    };
    visit(roots);
  }
  if (!exists || clash) return file;
  const path = (p: PathExprNode): PathExprNode =>
    p.segments.length === 2 && p.segments[0] === from && (NODE_INPUTS as readonly string[]).includes(p.segments[1]!) && !isVm(file, from) ? { ...p, segments: [to, p.segments[1]!] } : p;
  return mapFile(file, (d) => {
    switch (d.kind) {
      case "artboard":
      case "prefab": {
        if (d.name !== owner) return d;
        const rename = (n: SceneNode): SceneNode => {
          const components = renameInComponents(n.components, from, to, registry);
          const id = n.id === from ? to : n.id;
          return id === n.id && components === n.components ? n : { ...n, id, components };
        };
        if (d.kind === "artboard") {
          const nodes = mapNodesDeep(d.nodes, rename);
          return nodes === d.nodes ? d : { ...d, nodes };
        }
        const children = mapNodesDeep(d.children, rename);
        const components = renameInComponents(d.components, from, to, registry);
        return children === d.children && components === d.components ? d : { ...d, children, components };
      }
      case "timeline": {
        if (!d.tracks.some((t) => t.node === from)) return d;
        return { ...d, tracks: d.tracks.map((t) => (t.node === from ? { ...t, node: to } : t)) };
      }
      case "machine":
        return mapTransitions(d, (t) => {
          if (t.trigger.kind !== "when") return t;
          const e = mapPaths(t.trigger.expr, path);
          return e === t.trigger.expr ? t : { ...t, trigger: { kind: "when", expr: e } };
        });
      default:
        return d;
    }
  });
}
