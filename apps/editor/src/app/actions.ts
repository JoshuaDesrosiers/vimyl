/**
 * Document actions shared by the hierarchy, the inspector and the stage: each reads the selection, builds operations
 * (pure planners in `panels/` and `model/`), runs them as one undoable command, fixes the selection and announces the result.
 */
import type { SceneNode } from "@griddle/lang";
import { newComponent, type Op } from "../model/ops";
import { planScriptDecl, scriptPath, scriptTemplate, validateComponentName } from "../model/new-script";
import { findIn, findOwner, rootsOf } from "../model/tree";
import { ROOT_ID, cannotAdd, planAddNode, planCreatePrefab, planDelete, planDuplicate, planKeyMove, planMove, validateNodeId, type DropPosition } from "../panels/hierarchy-model";
import { announce } from "../theme/announce";
import type { Editor } from "./editor";

/** The owner (artboard or prefab) being edited and the ids of the selected nodes in it. */
export function selectedNodes(editor: Editor): { owner: string; ids: string[] } | null {
  const owner = editor.project.peek().activeOwner.peek();
  if (owner === null) return null;
  const ids = editor.project
    .peek()
    .selection.items.peek()
    .flatMap((i) => (i.kind === "node" && i.owner === owner ? [i.id] : []));
  return { owner, ids };
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Adds a node of `type` as the last child of the single selected node, or at the end of the top level. */
export function addNode(editor: Editor, type: SceneNode["nodeType"]): string | null {
  const doc = editor.doc.peek();
  const sel = selectedNodes(editor);
  if (doc === null || sel === null) return null;
  const file = doc.file.peek();
  const blocked = cannotAdd(file, type);
  if (blocked !== null) {
    announce(`Cannot add ${type}: ${blocked}`);
    return null;
  }
  const parent = sel.ids.length === 1 ? sel.ids[0]! : null;
  const plan = planAddNode(file, sel.owner, parent, type);
  if (plan === null || !doc.run(`Add ${type}`, [plan.op])) return null;
  editor.project.peek().selection.set([{ kind: "node", owner: sel.owner, id: plan.id }]);
  announce(`Added ${plan.id}`);
  return plan.id;
}

/** Duplicates the selected nodes. */
export function duplicateSelection(editor: Editor): void {
  const doc = editor.doc.peek();
  const sel = selectedNodes(editor);
  if (doc === null || sel === null || sel.ids.length === 0) return;
  const plan = planDuplicate(doc.file.peek(), sel.owner, sel.ids);
  if (plan === null || !doc.run("Duplicate", plan.ops)) return;
  editor.project.peek().selection.set(plan.newIds.map((id) => ({ kind: "node" as const, owner: sel.owner, id })));
  announce(`Duplicated ${plural(plan.newIds.length, "node")}`);
}

/** Deletes the selected nodes. */
export function deleteSelection(editor: Editor): void {
  const doc = editor.doc.peek();
  const sel = selectedNodes(editor);
  if (doc === null || sel === null || sel.ids.length === 0) return;
  const ops = planDelete(doc.file.peek(), sel.owner, sel.ids);
  if (ops === null || !doc.run("Delete", ops)) return;
  editor.project.peek().selection.clear();
  announce(`Deleted ${plural(ops.length, "node")}`);
}

/** Turns the single selected node into a prefab and makes the prefab the active scope's neighbour in the assets list. */
export function createPrefabFromSelection(editor: Editor): void {
  const doc = editor.doc.peek();
  const sel = selectedNodes(editor);
  if (doc === null || sel === null || sel.ids.length !== 1) {
    announce("Select one node to create a prefab from");
    return;
  }
  const plan = planCreatePrefab(doc.file.peek(), sel.owner, sel.ids[0]!);
  if (plan === null) {
    announce("Cannot create a prefab: the file has no sprite for it to use");
    return;
  }
  if (doc.run("Create prefab", [plan.op])) announce(`Created prefab ${plan.name}`);
}

/** Asks for a new id for the single selected node and renames it, with every reference. */
export function renameSelected(editor: Editor): void {
  const doc = editor.doc.peek();
  const sel = selectedNodes(editor);
  if (doc === null || sel === null || sel.ids.length !== 1) return;
  const id = sel.ids[0]!;
  editor.ask({
    title: "Rename node",
    label: "Id",
    initial: id,
    confirm: "Rename",
    validate: (v) => validateNodeId(doc.file.peek(), v, id),
    onSubmit: (to) => {
      if (to === id) return;
      if (doc.run("Rename node", [{ t: "renameNode", node: { owner: sel.owner, id }, to }])) {
        editor.project.peek().selection.set([{ kind: "node", owner: sel.owner, id: to }]);
        announce(`Renamed ${id} to ${to}`);
      }
    },
  });
}

/** Moves nodes (a drop, or keyboard). */
export function moveNodes(editor: Editor, ids: readonly string[], target: string, position: DropPosition): boolean {
  const doc = editor.doc.peek();
  const owner = editor.project.peek().activeOwner.peek();
  if (doc === null || owner === null) return false;
  const ops = planMove(doc.file.peek(), owner, ids, target, position);
  if (ops === null) return false;
  const ok = doc.run("Move nodes", ops);
  if (ok) announce(`Moved ${plural(ops.length, "node")}`);
  return ok;
}

/** Alt+arrow reorder and reparent of the selected node. */
export function keyMove(editor: Editor, id: string, key: "up" | "down" | "indent" | "outdent"): boolean {
  const doc = editor.doc.peek();
  const owner = editor.project.peek().activeOwner.peek();
  if (doc === null || owner === null || id === ROOT_ID) return false;
  const ops = planKeyMove(doc.file.peek(), owner, id, key);
  if (ops === null) return false;
  const ok = doc.run("Move node", ops);
  if (ok) announce(`Moved ${id}`);
  return ok;
}

/** The target of component actions: a node, or (id null) a prefab root. */
export interface CompTarget {
  owner: string;
  id: string | null;
}

/** Appends a new component of `type` to each target, as one undoable command. */
export function addComponent(editor: Editor, targets: CompTarget | readonly CompTarget[], type: string): boolean {
  const doc = editor.doc.peek();
  if (doc === null) return false;
  const file = doc.file.peek();
  const ops: Op[] = [];
  for (const target of Array.isArray(targets) ? (targets as readonly CompTarget[]) : [targets as CompTarget]) {
    const o = findOwner(file, target.owner);
    if (o === null) continue;
    const list = target.id === null ? (o.kind === "prefab" ? o.components : null) : (findIn(rootsOf(o), target.id)?.components ?? null);
    if (list === null || list.some((c) => c.type === type)) continue;
    ops.push({ t: "insertComponent", at: { ...target, index: list.length }, component: newComponent(type) });
  }
  const ok = ops.length > 0 && doc.run(`Add ${type}`, ops);
  if (ok) announce(ops.length === 1 ? `Added component ${type}` : `Added component ${type} to ${ops.length} nodes`);
  return ok;
}

/**
 * Asks for a name, writes `scripts/<Name>.ts` from the template, declares it in the file and, when `attach` is given, adds the
 * component to that target. The file write is not part of the undo history; the declaration and the component are.
 */
export function newScriptComponent(editor: Editor, attach: CompTarget | null): void {
  const project = editor.project.peek();
  const doc = editor.doc.peek();
  if (doc === null) return;
  editor.ask({
    title: "New script component",
    label: "Component name",
    confirm: "Create",
    validate: (v) => validateComponentName(v, new Set(project.registry.peek().keys())),
    onSubmit: (name) => {
      project.setScript(scriptPath(name), scriptTemplate(name));
      const ops: Op[] = [];
      const decl = planScriptDecl(doc.file.peek(), name);
      if (decl !== null) ops.push(decl);
      doc.run("New script component", ops);
      if (attach !== null) addComponent(editor, attach, name);
      // In Code mode the new script opens in its own tab, ready to be written.
      if (editor.layout.mode.peek() === "code") editor.gotoSource(scriptPath(name), 1, 1);
      announce(`Created script component ${name}`);
    },
  });
}
