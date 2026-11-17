/**
 * The typed operations every document mutation goes through. An operation is plain data; `applyOp` applies it to an
 * immutable `.grd` AST and returns the new AST together with the inverse operation, so a command is undone by applying
 * the inverses in reverse order. Nothing here touches the runtime: the stage turns operations into runtime patches
 * (`stage/patches.ts`).
 *
 * Operations that rewrite references across the file (renames) have `restoreFile` as their inverse, which puts the
 * previous AST back exactly.
 */
import { ZERO_SPAN, valuesEqual, type ArtboardNode, type ComponentFieldNode, type ComponentNode, type DeclNode, type Expr, type FileNode, type MachineNode, type PhysicsNode, type SceneNode, type SchemaRegistry, type TimelineNode, type Value, type ViewModelPropNode } from "@griddle/lang";
import type { KeyRef } from "../animate/timeline-model";
import { renameNodeId, renameViewModelProp } from "./refs";
import {
  componentAt,
  componentsAt,
  findIn,
  findNode,
  findOwner,
  findViewModel,
  insertNode,
  isWithin,
  mapNode,
  ownerIndex,
  removeNode,
  rootsOf,
  withComponents,
  withDecl,
  withRoots,
  type CompAddr,
  type NodeAddr,
  type Owner,
} from "./tree";

/** One changed texel of a sprite frame. */
export interface PixelChange {
  x: number;
  y: number;
  /** The palette character. */
  ch: string;
}

/** A document mutation. */
export type Op =
  | { t: "setProp"; node: NodeAddr; key: string; value: Value | null }
  | { t: "setBind"; node: NodeAddr; bind: Expr | null }
  | { t: "renameNode"; node: NodeAddr; to: string }
  | { t: "insertNode"; owner: string; parent: string | null; index: number; node: SceneNode }
  | { t: "removeNode"; node: NodeAddr }
  | { t: "moveNode"; node: NodeAddr; parent: string | null; index: number }
  | { t: "insertComponent"; at: CompAddr; component: ComponentNode }
  | { t: "removeComponent"; at: CompAddr }
  | { t: "moveComponent"; at: CompAddr; to: number }
  | { t: "replaceComponent"; at: CompAddr; component: ComponentNode }
  | { t: "setField"; at: CompAddr; key: string; value: Value | null; pos?: number; field?: ComponentFieldNode }
  | { t: "setDisabled"; at: CompAddr; disabled: boolean }
  | { t: "insertDecl"; index: number; decl: DeclNode }
  | { t: "removeDecl"; index: number }
  | { t: "replaceDecl"; index: number; decl: DeclNode }
  | { t: "paintPixels"; sprite: string; frame: number; changes: readonly PixelChange[] }
  | { t: "insertVmProp"; vm: string; index: number; prop: ViewModelPropNode }
  | { t: "removeVmProp"; vm: string; index: number }
  | { t: "replaceVmProp"; vm: string; index: number; prop: ViewModelPropNode }
  | { t: "renameVmProp"; vm: string; from: string; to: string }
  /** Timeline edits (spec `editor-animate`). They address the timeline by name and are applied by `animate/timeline-model.ts`. */
  | { t: "addTrack"; timeline: string; node: string; prop: string }
  | { t: "removeTrack"; timeline: string; node: string; prop: string }
  | { t: "setKey"; timeline: string; node: string; prop: string; frame: number; value: Value }
  | { t: "moveKeys"; timeline: string; refs: readonly KeyRef[]; delta: number; copy?: boolean }
  | { t: "deleteKeys"; timeline: string; refs: readonly KeyRef[] }
  | { t: "setTimelineProps"; timeline: string; frames?: number; fps?: number; loop?: boolean }
  /** Puts a whole timeline or machine back (the inverse of the edits above, and the way the machine graph edits). `name` is the one it replaces. */
  | { t: "replaceTimeline"; name: string; value: TimelineNode }
  | { t: "replaceMachine"; name: string; value: MachineNode }
  | { t: "restoreFile"; file: FileNode };

/**
 * Operations whose code lives in a lazily loaded editor. The animate dock registers the timeline operations when it loads, so the
 * editor's first load does not carry them; an operation nobody registered does not apply.
 */
const EXTENSIONS = new Map<Op["t"], (file: FileNode, op: Op, ctx: OpContext) => OpResult | null>();

/**
 * Registers the handlers of operations defined outside this file. Called once by the module that defines them.
 *
 * @example
 * registerOps({ setKey: (file, op) => ... });
 */
export function registerOps(handlers: { [K in Op["t"]]?: (file: FileNode, op: Extract<Op, { t: K }>, ctx: OpContext) => OpResult | null }): void {
  for (const [k, h] of Object.entries(handlers)) EXTENSIONS.set(k as Op["t"], h as (file: FileNode, op: Op, ctx: OpContext) => OpResult | null);
}

/** What an operation needs besides the file: the component schemas, to know which fields reference nodes. */
export interface OpContext {
  registry: SchemaRegistry;
}

/** The result of applying an operation. */
export interface OpResult {
  file: FileNode;
  /** The operation that undoes this one when applied to `file`. */
  inverse: Op;
}

const EMPTY_REGISTRY: SchemaRegistry = new Map();

function setOwnerRoots(file: FileNode, ownerName: string, nodes: SceneNode[]): FileNode | null {
  const at = ownerIndex(file, ownerName);
  if (at < 0) return null;
  return withDecl(file, at, withRoots(file.decls[at] as Owner, nodes));
}

function replaceAt<T>(list: readonly T[], i: number, item: T): T[] {
  const out = list.slice();
  out[i] = item;
  return out;
}

function sameValue(a: Value | null, b: Value | null): boolean {
  return a === b || (a !== null && b !== null && valuesEqual(a, b));
}

/**
 * Applies one operation. Returns `null` when it does not apply (a missing target, an out-of-range index) or changes
 * nothing, so callers can skip it without recording an undo step.
 *
 * @example
 * const r = applyOp(file, { t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 12, y: 42 } });
 * if (r) file = r.file;
 */
export function applyOp(file: FileNode, op: Op, ctx: OpContext = { registry: EMPTY_REGISTRY }): OpResult | null {
  switch (op.t) {
    case "setProp": {
      const o = findOwner(file, op.node.owner);
      const n = o === null ? null : findIn(rootsOf(o), op.node.id);
      if (o === null || n === null) return null;
      const old = Object.prototype.hasOwnProperty.call(n.props, op.key) ? n.props[op.key]! : null;
      if (sameValue(old, op.value)) return null;
      const props = { ...n.props };
      if (op.value === null) delete props[op.key];
      else props[op.key] = op.value;
      const next = setOwnerRoots(file, op.node.owner, mapNode(rootsOf(o), n.id, (x) => ({ ...x, props }))!);
      return next === null ? null : { file: next, inverse: { t: "setProp", node: op.node, key: op.key, value: old } };
    }
    case "setBind": {
      const o = findOwner(file, op.node.owner);
      const n = o === null ? null : findIn(rootsOf(o), op.node.id);
      if (o === null || n === null || n.bind === op.bind) return null;
      const next = setOwnerRoots(file, op.node.owner, mapNode(rootsOf(o), n.id, (x) => ({ ...x, bind: op.bind }))!);
      return next === null ? null : { file: next, inverse: { t: "setBind", node: op.node, bind: n.bind } };
    }
    case "renameNode": {
      const next = renameNodeId(file, op.node.owner, op.node.id, op.to, ctx.registry);
      return next === file ? null : { file: next, inverse: { t: "restoreFile", file } };
    }
    case "insertNode": {
      const o = findOwner(file, op.owner);
      if (o === null) return null;
      const roots = insertNode(rootsOf(o), op.parent, op.index, op.node);
      if (roots === null) return null;
      const next = setOwnerRoots(file, op.owner, roots);
      return next === null ? null : { file: next, inverse: { t: "removeNode", node: { owner: op.owner, id: op.node.id } } };
    }
    case "removeNode": {
      const o = findOwner(file, op.node.owner);
      if (o === null) return null;
      const r = removeNode(rootsOf(o), op.node.id);
      if (r === null) return null;
      const next = setOwnerRoots(file, op.node.owner, r.nodes);
      return next === null ? null : { file: next, inverse: { t: "insertNode", owner: op.node.owner, parent: r.parent, index: r.index, node: r.removed } };
    }
    case "moveNode": {
      const o = findOwner(file, op.node.owner);
      if (o === null) return null;
      const moving = findIn(rootsOf(o), op.node.id);
      if (moving === null) return null;
      if (op.parent !== null && isWithin(moving, op.parent)) return null;
      const r = removeNode(rootsOf(o), op.node.id);
      if (r === null) return null;
      const roots = insertNode(r.nodes, op.parent, op.index, r.removed);
      if (roots === null) return null;
      if (r.parent === op.parent && r.index === indexOfChild(roots, op.parent, op.node.id)) return null;
      const next = setOwnerRoots(file, op.node.owner, roots);
      return next === null ? null : { file: next, inverse: { t: "moveNode", node: op.node, parent: r.parent, index: r.index } };
    }
    case "insertComponent": {
      const list = componentsAt(file, op.at.owner, op.at.id);
      if (list === null) return null;
      const index = Math.max(0, Math.min(op.at.index, list.length));
      const comps = list.slice();
      comps.splice(index, 0, op.component);
      const next = withComponents(file, op.at.owner, op.at.id, comps);
      return next === null ? null : { file: next, inverse: { t: "removeComponent", at: { ...op.at, index } } };
    }
    case "removeComponent": {
      const list = componentsAt(file, op.at.owner, op.at.id);
      const c = list?.[op.at.index];
      if (list === null || c === undefined) return null;
      const comps = list.slice();
      comps.splice(op.at.index, 1);
      const next = withComponents(file, op.at.owner, op.at.id, comps);
      return next === null ? null : { file: next, inverse: { t: "insertComponent", at: op.at, component: c } };
    }
    case "moveComponent": {
      const list = componentsAt(file, op.at.owner, op.at.id);
      if (list === null || op.at.index >= list.length || op.to < 0 || op.to >= list.length || op.to === op.at.index) return null;
      const comps = list.slice();
      const [c] = comps.splice(op.at.index, 1);
      comps.splice(op.to, 0, c!);
      const next = withComponents(file, op.at.owner, op.at.id, comps);
      return next === null ? null : { file: next, inverse: { t: "moveComponent", at: { ...op.at, index: op.to }, to: op.at.index } };
    }
    case "replaceComponent": {
      const list = componentsAt(file, op.at.owner, op.at.id);
      const old = list?.[op.at.index];
      if (list === null || old === undefined || old === op.component) return null;
      const next = withComponents(file, op.at.owner, op.at.id, replaceAt(list, op.at.index, op.component));
      return next === null ? null : { file: next, inverse: { t: "replaceComponent", at: op.at, component: old } };
    }
    case "setField": {
      const list = componentsAt(file, op.at.owner, op.at.id);
      const c = list?.[op.at.index];
      if (list === null || c === undefined) return null;
      const at = c.fields.findIndex((f) => f.key === op.key);
      const old = at < 0 ? null : c.fields[at]!;
      if (sameValue(old === null ? null : old.value, op.value)) return null;
      let fields: ComponentFieldNode[];
      let inverse: Op;
      if (op.value === null) {
        fields = c.fields.slice();
        fields.splice(at, 1);
        inverse = { t: "setField", at: op.at, key: op.key, value: old!.value, pos: at, field: old! };
      } else if (old === null) {
        fields = c.fields.slice();
        const pos = op.pos === undefined ? fields.length : Math.max(0, Math.min(op.pos, fields.length));
        fields.splice(pos, 0, op.field !== undefined && op.field.value === op.value ? op.field : { kind: "field", key: op.key, value: op.value, span: ZERO_SPAN, valueSpan: ZERO_SPAN, comments: [] });
        inverse = { t: "setField", at: op.at, key: op.key, value: null };
      } else {
        fields = replaceAt(c.fields, at, { ...old, value: op.value });
        inverse = { t: "setField", at: op.at, key: op.key, value: old.value };
      }
      const next = withComponents(file, op.at.owner, op.at.id, replaceAt(list, op.at.index, { ...c, fields }));
      return next === null ? null : { file: next, inverse };
    }
    case "setDisabled": {
      const list = componentsAt(file, op.at.owner, op.at.id);
      const c = list?.[op.at.index];
      if (list === null || c === undefined || c.disabled === op.disabled) return null;
      const next = withComponents(file, op.at.owner, op.at.id, replaceAt(list, op.at.index, { ...c, disabled: op.disabled }));
      return next === null ? null : { file: next, inverse: { t: "setDisabled", at: op.at, disabled: c.disabled } };
    }
    case "insertDecl": {
      if (op.index < 0 || op.index > file.decls.length) return null;
      const decls = file.decls.slice();
      decls.splice(op.index, 0, op.decl);
      return { file: { ...file, decls }, inverse: { t: "removeDecl", index: op.index } };
    }
    case "removeDecl": {
      const d = file.decls[op.index];
      if (d === undefined) return null;
      const decls = file.decls.slice();
      decls.splice(op.index, 1);
      return { file: { ...file, decls }, inverse: { t: "insertDecl", index: op.index, decl: d } };
    }
    case "replaceDecl": {
      const d = file.decls[op.index];
      if (d === undefined || d === op.decl || d.kind !== op.decl.kind) return null;
      return { file: withDecl(file, op.index, op.decl), inverse: { t: "replaceDecl", index: op.index, decl: d } };
    }
    case "paintPixels": {
      const at = file.decls.findIndex((d) => d.kind === "sprite" && d.name === op.sprite);
      const decl = at < 0 ? undefined : file.decls[at];
      if (decl === undefined || decl.kind !== "sprite") return null;
      const sprite = decl;
      const frame = sprite.frames[op.frame];
      if (frame === undefined) return null;
      const rows = frame.rows.slice();
      const undo: PixelChange[] = [];
      for (const c of op.changes) {
        const row = rows[c.y];
        if (row === undefined || c.x < 0 || c.x >= row.length || c.ch.length !== 1) continue;
        const before = row[c.x]!;
        if (before === c.ch) continue;
        rows[c.y] = row.slice(0, c.x) + c.ch + row.slice(c.x + 1);
        undo.push({ x: c.x, y: c.y, ch: before });
      }
      if (undo.length === 0) return null;
      const frames = replaceAt(sprite.frames, op.frame, { ...frame, rows });
      // Inverse changes are applied in reverse so a pixel painted twice in one stroke returns to its first value.
      return { file: withDecl(file, at, { ...sprite, frames }), inverse: { t: "paintPixels", sprite: op.sprite, frame: op.frame, changes: undo.reverse() } };
    }
    case "insertVmProp": {
      const vm = findViewModel(file, op.vm);
      if (vm === null || op.index < 0 || op.index > vm.decl.props.length || vm.decl.props.some((p) => p.name === op.prop.name)) return null;
      const props = vm.decl.props.slice();
      props.splice(op.index, 0, op.prop);
      return { file: withDecl(file, vm.index, { ...vm.decl, props }), inverse: { t: "removeVmProp", vm: op.vm, index: op.index } };
    }
    case "removeVmProp": {
      const vm = findViewModel(file, op.vm);
      const p = vm?.decl.props[op.index];
      if (vm === null || p === undefined) return null;
      const props = vm.decl.props.slice();
      props.splice(op.index, 1);
      return { file: withDecl(file, vm.index, { ...vm.decl, props }), inverse: { t: "insertVmProp", vm: op.vm, index: op.index, prop: p } };
    }
    case "replaceVmProp": {
      const vm = findViewModel(file, op.vm);
      const p = vm?.decl.props[op.index];
      if (vm === null || p === undefined || p === op.prop) return null;
      if (vm.decl.props.some((q, i) => i !== op.index && q.name === op.prop.name)) return null;
      return { file: withDecl(file, vm.index, { ...vm.decl, props: replaceAt(vm.decl.props, op.index, op.prop) }), inverse: { t: "replaceVmProp", vm: op.vm, index: op.index, prop: p } };
    }
    case "renameVmProp": {
      const next = renameViewModelProp(file, op.vm, op.from, op.to);
      return next === file ? null : { file: next, inverse: { t: "restoreFile", file } };
    }
    case "restoreFile":
      return op.file === file ? null : { file: op.file, inverse: { t: "restoreFile", file } };
    case "addTrack":
    case "removeTrack":
    case "setKey":
    case "moveKeys":
    case "deleteKeys":
    case "setTimelineProps":
    case "replaceTimeline":
      // Defined by the animate dock (`animate/timeline-ops.ts`), which registers them when its code loads. Only that code makes them.
      return EXTENSIONS.get(op.t)?.(file, op, ctx) ?? null;
    case "replaceMachine": {
      const at = file.decls.findIndex((d) => d.kind === "machine" && d.name === op.name);
      const old = file.decls[at];
      if (old === undefined || old.kind !== "machine" || old === op.value) return null;
      return { file: withDecl(file, at, op.value), inverse: { t: "replaceMachine", name: op.value.name, value: old } };
    }
  }
}


function indexOfChild(roots: readonly SceneNode[], parent: string | null, id: string): number {
  const list = parent === null ? roots : (findIn(roots, parent)?.children ?? []);
  return list.findIndex((n) => n.id === id);
}

/** The result of applying a list of operations. */
export interface OpsResult {
  file: FileNode;
  /** The operations that undo the list, already in the order to apply them. */
  inverse: Op[];
  /** The operations that did apply (skipped ones are dropped). */
  applied: Op[];
}

/**
 * Applies operations in order. Operations that do not apply are skipped. Returns `null` when none did.
 *
 * @example
 * const r = applyOps(file, [op1, op2]);
 * const undone = r && applyOps(r.file, r.inverse);
 */
export function applyOps(file: FileNode, ops: readonly Op[], ctx?: OpContext): OpsResult | null {
  let cur = file;
  const inverse: Op[] = [];
  const applied: Op[] = [];
  for (const op of ops) {
    const r = applyOp(cur, op, ctx);
    if (r === null) continue;
    cur = r.file;
    inverse.unshift(r.inverse);
    applied.push(op);
  }
  return applied.length === 0 ? null : { file: cur, inverse, applied };
}

// ------------------------------------------------------------------ builders

/** A new empty component block of `type`. */
export function newComponent(type: string): ComponentNode {
  return { kind: "component", type, disabled: false, fields: [], span: ZERO_SPAN, comments: [], trailingComments: [] };
}

/** A new scene node of the given form with sensible defaults, ready for `insertNode`. */
export function newNode(nodeType: SceneNode["nodeType"], id: string, extra: Record<string, Value> = {}): SceneNode {
  const base: Record<string, Value> = {};
  switch (nodeType) {
    case "rect":
      base.at = { t: "vec", x: 0, y: 0 };
      base.size = { t: "vec", x: 16, y: 16 };
      base.fill = { t: "ident", v: "w" };
      break;
    case "text":
      base.at = { t: "vec", x: 0, y: 0 };
      base.text = { t: "str", v: "text" };
      break;
    case "sprite":
    case "nineslice":
    case "progress":
      base.at = { t: "vec", x: 0, y: 0 };
      break;
    case "group":
    case "camera":
      break;
  }
  return { kind: "node", nodeType, id, props: { ...base, ...extra }, bind: null, children: [], components: [], span: ZERO_SPAN, comments: [], trailingComments: [] };
}

/** The settings of an artboard's `physics { }` block, or a new empty one. */
export function physicsOf(board: ArtboardNode): PhysicsNode {
  return board.physics ?? { kind: "physics", gravity: null, scale: null, rate: null, layers: null, deterministic: null, span: ZERO_SPAN, comments: [], trailingComments: [] };
}

/** Looks a node up for the stage and inspector: the node and its address. */
export function lookup(file: FileNode, owner: string, id: string): SceneNode | null {
  return findNode(file, { owner, id });
}

/** Re-exported for callers that build component operations. */
export { componentAt };
