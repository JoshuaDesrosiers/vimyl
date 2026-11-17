/**
 * Editing several things at once. The inspector works on a list of targets (selected nodes, or a prefab root). Components
 * and fields that every target has are shown once; a field whose values differ shows as mixed, and an edit is written
 * to every target.
 */
import { valuesEqual, type ComponentNode, type FieldSchema, type FileNode, type SceneNode, type Value } from "@griddle/lang";
import type { Op } from "../model/ops";
import { componentsAt, findNode } from "../model/tree";
import type { SelItem } from "../model/selection";

/** Something the inspector edits: a node, or (`id: null`) a prefab's root. */
export interface Target {
  owner: string;
  id: string | null;
}

/** The targets of a selection. */
export function targetsOf(items: readonly SelItem[]): Target[] {
  return items.map((i) => (i.kind === "node" ? { owner: i.owner, id: i.id } : { owner: i.name, id: null }));
}

/** The nodes behind the node targets (prefab roots are skipped). */
export function nodesOf(file: FileNode, targets: readonly Target[]): SceneNode[] {
  const out: SceneNode[] = [];
  for (const t of targets) {
    if (t.id === null) continue;
    const n = findNode(file, { owner: t.owner, id: t.id });
    if (n !== null) out.push(n);
  }
  return out;
}

/** One component type that every target has: where it is on each, and the blocks themselves. */
export interface SharedComponent {
  type: string;
  /** Same length and order as the targets. */
  at: { owner: string; id: string | null; index: number }[];
  comps: ComponentNode[];
}

/**
 * The components every target has, in the order of the first target. When a target has a type twice, its first block is used.
 *
 * @example
 * sharedComponents(file, targets).map((c) => c.type);
 */
export function sharedComponents(file: FileNode, targets: readonly Target[]): SharedComponent[] {
  if (targets.length === 0) return [];
  const lists = targets.map((t) => componentsAt(file, t.owner, t.id));
  if (lists.some((l) => l === null)) return [];
  const first = lists[0]!;
  const out: SharedComponent[] = [];
  const seen = new Set<string>();
  for (const c of first) {
    if (seen.has(c.type)) continue;
    seen.add(c.type);
    const at: SharedComponent["at"] = [];
    const comps: ComponentNode[] = [];
    let all = true;
    for (let k = 0; k < targets.length; k++) {
      const list = lists[k]!;
      const index = list.findIndex((x) => x.type === c.type);
      if (index < 0) {
        all = false;
        break;
      }
      at.push({ owner: targets[k]!.owner, id: targets[k]!.id, index });
      comps.push(list[index]!);
    }
    if (all) out.push({ type: c.type, at, comps });
  }
  return out;
}

/** The value of a field on one component block: written, or the schema default. */
export function fieldValue(c: ComponentNode, fs: FieldSchema): Value {
  for (const f of c.fields) if (f.key === fs.key) return f.value;
  return fs.default;
}

/** The value of a field across the targets: the common value, or `mixed` with the first target's value. */
export function sharedValue(shared: SharedComponent, fs: FieldSchema): { value: Value; mixed: boolean } {
  const first = fieldValue(shared.comps[0]!, fs);
  for (let i = 1; i < shared.comps.length; i++) if (!valuesEqual(first, fieldValue(shared.comps[i]!, fs))) return { value: first, mixed: true };
  return { value: first, mixed: false };
}

/** Whether the field differs from its default on any target (it will be written to the file). */
export function isChanged(shared: SharedComponent, fs: FieldSchema): boolean {
  return shared.comps.some((c) => !valuesEqual(fieldValue(c, fs), fs.default));
}

/** Operations that set a field on every target. A value equal to the default clears the field (the file stores only non-defaults). */
export function setFieldOps(shared: SharedComponent, fs: FieldSchema, value: Value): Op[] {
  const clear = valuesEqual(value, fs.default);
  return shared.at.map((at) => ({ t: "setField", at, key: fs.key, value: clear ? null : value }));
}

/** Operations that put every field of the schema back to its default (unknown fields are kept). */
export function resetOps(shared: SharedComponent, schemaKeys: readonly string[]): Op[] {
  const ops: Op[] = [];
  shared.at.forEach((at, i) => {
    for (const key of schemaKeys) if (shared.comps[i]!.fields.some((f) => f.key === key)) ops.push({ t: "setField", at, key, value: null });
  });
  return ops;
}

/** Operations that enable or disable the component on every target. */
export function enabledOps(shared: SharedComponent, enabled: boolean): Op[] {
  return shared.at.map((at) => ({ t: "setDisabled", at, disabled: !enabled }));
}

/** Operations that remove the component from every target. */
export function removeOps(shared: SharedComponent): Op[] {
  return shared.at.map((at) => ({ t: "removeComponent", at }));
}

/** Operations that move the component one place up or down on every target (those already at the end are left). */
export function moveOps(file: FileNode, shared: SharedComponent, dir: -1 | 1): Op[] {
  const ops: Op[] = [];
  for (const at of shared.at) {
    const n = componentsAt(file, at.owner, at.id)?.length ?? 0;
    const to = at.index + dir;
    if (to >= 0 && to < n) ops.push({ t: "moveComponent", at, to });
  }
  return ops;
}

/** Whether the component can move in that direction on at least one target. */
export function canMove(file: FileNode, shared: SharedComponent, dir: -1 | 1): boolean {
  return moveOps(file, shared, dir).length > 0;
}

/** The values copied from a component: its type and its written fields. */
export interface ComponentClip {
  type: string;
  fields: ComponentNode["fields"];
}

/** Copies the values of the first target's component. */
export function copyValues(shared: SharedComponent): ComponentClip {
  return { type: shared.type, fields: shared.comps[0]!.fields };
}

/** Operations that paste copied values onto the component of every target (the enabled state is kept). `[]` when the types differ. */
export function pasteOps(shared: SharedComponent, clip: ComponentClip): Op[] {
  if (clip.type !== shared.type) return [];
  return shared.at.map((at, i) => ({ t: "replaceComponent", at, component: { ...shared.comps[i]!, fields: clip.fields } }));
}
