import type { FileNode } from "@griddle/lang";
﻿import { useMemo, useRef, useState, type DragEvent, type HTMLAttributes, type KeyboardEvent } from "react";
import { addComponent, addNode, type CompTarget, createPrefabFromSelection, deleteSelection, duplicateSelection, keyMove, moveNodes, newScriptComponent, renameSelected } from "../app/actions";
import { useEditor } from "../app/context";
import { addComponentEntries, NEW_SCRIPT_ID } from "../model/schemas";
import { selKey, type SelItem } from "../model/selection";
import { findNode } from "../model/tree";
import { ContextMenu } from "../theme/ContextMenu";
import type { MenuEntry } from "../theme/Menu";
import { MenuButton } from "../theme/MenuButton";
import { Tree, type SelectMods, type TreeItem } from "../theme/Tree";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { ADDABLE, ROOT_ID, cannotAdd, countNodes, dropPosition, flattenRows, frameCount, nodeGlyph, type DropPosition, type HRow } from "./hierarchy-model";

const addNodeEntries = (file: Parameters<typeof cannotAdd>[0] | null): MenuEntry[] => [
  {
    kind: "group",
    label: "Add node",
    items: ADDABLE.map((t) => {
      const why = file === null ? "no document" : cannotAdd(file, t);
      return { id: `add:${t}`, label: t, disabled: why !== null, ...(why !== null ? { hint: why } : {}) };
    }),
  },
];

const nodeMenu = (): MenuEntry[] => [
  { kind: "item", id: "add-component", label: "Add component…" },
  { kind: "item", id: "rename", label: "Rename…", hint: "F2" },
  { kind: "item", id: "duplicate", label: "Duplicate", hint: "Ctrl+D" },
  { kind: "item", id: "prefab", label: "Create prefab from node" },
  { kind: "item", id: "delete", label: "Delete", hint: "Del" },
];

interface Ctx {
  x: number;
  y: number;
  stage: "main" | "component";
  /** The sprite the right-clicked node draws, for Quick edit and Open sprite. */
  sprite?: string;
}

/** The sprite a node draws (sprite, nine-slice and progress nodes), if any. */
function spriteOfNode(file: FileNode | null, owner: string | null, id: string): string | null {
  if (file === null || owner === null) return null;
  const n = findNode(file, { owner, id });
  const v = n?.props.sprite;
  return v !== undefined && v.t === "ident" ? v.v : null;
}

/**
 * The hierarchy section: an ARIA `tree` of the nodes of the artboard (or prefab) being edited.
 *
 * - Arrow keys, Home, End, type-to-select, Right and Left to expand and collapse; Shift extends the selection.
 * - Alt+Up and Alt+Down reorder, Alt+Right and Alt+Left reparent; dragging does the same with a pointer. All undoable.
 * - Context menu (right click, the menu key or Shift+F10): add node, add component, rename, duplicate, delete, create prefab.
 * - Virtualized above 200 rows.
 */
export function HierarchyPanel() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const owner = useSignalValue(project.activeOwner);
  const collapsed = useSignalValue(editor.collapsed);
  const focus = useSignalValue(editor.hierarchyFocus);
  const selKeys = useSignalValue(project.selection.keys);
  const file = useComputedValue(() => project.activeDoc.value?.file.value ?? null, [project]);
  const registry = useSignalValue(project.registry);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: DropPosition } | null>(null);
  const dragging = useRef<string[]>([]);
  const wrap = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => (file === null || owner === null ? [] : flattenRows(file, owner, collapsed)), [file, owner, collapsed]);
  const isPrefab = file !== null && owner !== null && file.decls.some((d) => d.kind === "prefab" && d.name === owner);

  const itemOf = (r: HRow): SelItem | null => {
    if (owner === null) return null;
    if (r.kind === "root") return isPrefab ? { kind: "prefab", name: owner } : null;
    return { kind: "node", owner, id: r.id };
  };

  const items: TreeItem[] = useMemo(() => {
    if (file === null || owner === null) return [];
    return rows.map((r) => {
      const sel = itemOf(r);
      const selected = sel === null ? false : selKeys.has(selKey(sel));
      if (r.kind === "root") {
        return {
          id: r.id,
          label: owner,
          depth: 0,
          expandable: false,
          expanded: true,
          selected,
          posInSet: 1,
          setSize: 1,
          name: `${owner}, ${isPrefab ? "prefab" : "artboard"}`,
          content: (
            <>
              <span className="glyph" data-t={isPrefab ? "prefab" : "artboard"} aria-hidden="true">{isPrefab ? "P" : "A"}</span>
              <span>{owner}</span>
              <span className="tail dim">{isPrefab ? "prefab" : "artboard"}</span>
            </>
          ),
        };
      }
      const n = r.node!;
      const comps = n.components.length;
      const frames = frameCount(file, n);
      const bits = [n.nodeType, n.id];
      if (n.bind !== null) bits.push("bound to data");
      if (comps > 0) bits.push(`${comps} ${comps === 1 ? "component" : "components"}`);
      return {
        id: r.id,
        label: n.id,
        depth: r.depth,
        expandable: r.expandable,
        expanded: r.expanded,
        selected,
        posInSet: r.posInSet,
        setSize: r.setSize,
        name: bits.join(", "),
        content: (
          <>
            <span className="glyph" data-t={n.nodeType} title={n.nodeType} aria-hidden="true">{nodeGlyph(n.nodeType)}</span>
            <span>{n.id}</span>
            <span className="tail">
              {n.bind !== null ? <span title="bound to data" aria-hidden="true">$</span> : null}
              {comps > 0 ? <span title={`${comps} components`} aria-hidden="true">x{comps}</span> : null}
              {n.nodeType === "nineslice" ? <span aria-hidden="true">9s</span> : null}
              {frames > 1 ? <span title={`${frames} frames`} aria-hidden="true">{frames}f</span> : null}
            </span>
          </>
        ),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, selKeys, file, owner, isPrefab]);

  const select = (id: string, mods: SelectMods) => {
    const row = rows.find((r) => r.id === id);
    if (row === undefined) return;
    const item = itemOf(row);
    const sel = project.selection;
    if (item === null) {
      if (!mods.extend && !mods.toggle) sel.clear();
      return;
    }
    if (mods.extend) {
      const order = rows.flatMap((r) => (r.kind === "node" ? [itemOf(r)!] : []));
      sel.extendTo(order, item);
    } else if (mods.toggle) sel.toggle(item);
    else sel.set([item]);
  };

  const toggle = (id: string, expand: boolean) => {
    const next = new Set(collapsed);
    if (expand) next.delete(id);
    else next.add(id);
    editor.collapsed.value = next;
  };

  const openMenuAt = (id: string, x: number, y: number) => {
    const row = rows.find((r) => r.id === id);
    if (row !== undefined && row.kind === "node" && !selKeys.has(selKey({ kind: "node", owner: owner!, id }))) select(id, { extend: false, toggle: false });
    const sprite = spriteOfNode(file, owner, id);
    setCtx(sprite === null ? { x, y, stage: "main" } : { x, y, stage: "main", sprite });
  };

  const onKeyDown = (e: KeyboardEvent, id: string): boolean => {
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const map: Record<string, "up" | "down" | "indent" | "outdent"> = { ArrowUp: "up", ArrowDown: "down", ArrowRight: "indent", ArrowLeft: "outdent" };
      const k = map[e.key];
      if (k !== undefined) {
        e.preventDefault();
        keyMove(editor, id, k);
        return true;
      }
    }
    if (e.key === "Delete" || (e.key === "Backspace" && !e.ctrlKey)) {
      e.preventDefault();
      deleteSelection(editor);
      return true;
    }
    if (e.key === "F2") {
      e.preventDefault();
      renameSelected(editor);
      return true;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateSelection(editor);
      return true;
    }
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenuAt(id, r.left + 24, r.bottom);
      return true;
    }
    return false;
  };

  const rowProps = (item: TreeItem): HTMLAttributes<HTMLDivElement> => {
    const props: HTMLAttributes<HTMLDivElement> & { draggable?: boolean } = {
      onContextMenu: (e) => {
        e.preventDefault();
        openMenuAt(item.id, e.clientX, e.clientY);
      },
    };
    if (item.id !== ROOT_ID) {
      props.draggable = true;
      props.onDragStart = (e: DragEvent) => {
        const mine = owner === null ? [] : project.selection.items.peek().flatMap((s) => (s.kind === "node" && s.owner === owner ? [s.id] : []));
        dragging.current = mine.includes(item.id) ? mine : [item.id];
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", dragging.current.join(","));
      };
    }
    props.onDragOver = (e: DragEvent) => {
      if (dragging.current.length === 0) return;
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const pos = item.id === ROOT_ID ? "into" : dropPosition(e.clientY - rect.top, rect.height, true);
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (drop === null || drop.id !== item.id || drop.pos !== pos) setDrop({ id: item.id, pos });
    };
    props.onDragLeave = () => setDrop((d) => (d !== null && d.id === item.id ? null : d));
    props.onDrop = (e: DragEvent) => {
      e.preventDefault();
      const pos = drop !== null && drop.id === item.id ? drop.pos : "into";
      const ids = dragging.current;
      dragging.current = [];
      setDrop(null);
      moveNodes(editor, ids, item.id, pos);
    };
    props.onDragEnd = () => {
      dragging.current = [];
      setDrop(null);
    };
    if (drop !== null && drop.id === item.id) props.className = drop.pos === "before" ? "drop-before" : drop.pos === "after" ? "drop-after" : "drop-into";
    return props;
  };

  const closeMenu = () => {
    setCtx(null);
    const el = wrap.current?.querySelector<HTMLElement>('[tabindex="0"]');
    el?.focus();
  };

  const pickContext = (id: string) => {
    if (id === "add-component") {
      setCtx((c) => (c === null ? c : { ...c, stage: "component" }));
      return;
    }
    const at = ctx;
    setCtx(null);
    const docPath = editor.doc.peek()?.path ?? null;
    if ((id === "quick-edit" || id === "open-sprite") && at?.sprite !== undefined && docPath !== null) {
      if (id === "quick-edit") editor.quickEdit.value = { doc: docPath, sprite: at.sprite, x: at.x, y: at.y };
      else editor.openTab({ kind: "sprite", doc: docPath, name: at.sprite });
      return;
    }
    if (id.startsWith("add:")) addNode(editor, id.slice(4) as Parameters<typeof addNode>[1]);
    else if (id === "rename") renameSelected(editor);
    else if (id === "duplicate") duplicateSelection(editor);
    else if (id === "delete") deleteSelection(editor);
    else if (id === "prefab") createPrefabFromSelection(editor);
    else if (id.startsWith("component:")) {
      const type = id.slice("component:".length);
      const targets: CompTarget[] = project.selection.items.peek().map((s) => (s.kind === "node" ? { owner: s.owner, id: s.id } : { owner: s.name, id: null }));
      if (type === NEW_SCRIPT_ID) newScriptComponent(editor, targets[0] ?? null);
      else addComponent(editor, targets, type);
    }
  };

  const menuEntries: MenuEntry[] = useMemo(() => {
    if (ctx === null) return [];
    if (ctx.stage === "main") {
      const sprite: MenuEntry[] =
        ctx.sprite !== undefined
          ? [
              { kind: "item", id: "quick-edit", label: `Quick edit ${ctx.sprite}` },
              { kind: "item", id: "open-sprite", label: `Open ${ctx.sprite} in a tab` },
              { kind: "separator" },
            ]
          : [];
      return [...sprite, ...addNodeEntries(file), { kind: "separator" }, ...nodeMenu()];
    }
    return addComponentEntries(registry).map((e) =>
      e.kind === "group" ? { ...e, items: e.items.map((i) => ({ ...i, id: `component:${i.id}` })) } : e.kind === "item" ? { ...e, id: `component:${e.id}` } : e,
    );
  }, [ctx, file, registry]);

  const count = file === null || owner === null ? 0 : countNodes(file, owner);

  return (
    <section className="sec side-sec">
      <h2 className="sec-h" data-k="hierarchy">
        Hierarchy <span className="meta">{count} {count === 1 ? "node" : "nodes"}</span>
        <MenuButton label="Add node" className="sec-act" wrapClassName="menu-wrap" entries={addNodeEntries(file)} onPick={(id) => addNode(editor, id.slice(4) as Parameters<typeof addNode>[1])}>
          <span aria-hidden="true">+</span>
          <span className="sr">Add node</span>
        </MenuButton>
      </h2>
      <div className="sec-body" ref={wrap}>
        {items.length === 0 ? (
          <p className="dim" style={{ padding: "4px 10px" }}>No artboard in this file.</p>
        ) : (
          <Tree
            label="Scene hierarchy"
            items={items}
            focusedId={focus}
            multiselectable
            onFocusChange={(id) => (editor.hierarchyFocus.value = id)}
            onSelect={select}
            onToggle={toggle}
            onSelectAll={() => owner !== null && project.selection.set(rows.flatMap((r) => (r.kind === "node" ? [itemOf(r)!] : [])))}
            rowProps={rowProps}
            onKeyDown={onKeyDown}
          />
        )}
        {ctx !== null ? (
          <ContextMenu label={ctx.stage === "main" ? "Node actions" : "Add component"} x={ctx.x} y={ctx.y} entries={menuEntries} searchable={ctx.stage === "component"} onPick={pickContext} onClose={closeMenu} />
        ) : null}
      </div>
    </section>
  );
}
