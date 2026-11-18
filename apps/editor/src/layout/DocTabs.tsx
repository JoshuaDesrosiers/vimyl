import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import { useEditor } from "../app/context";
import type { Editor } from "../app/editor";
import { tabDomId, tabLabel, type DocTab, type TabKind } from "../model/tabs";
import { loadable, useLoaded } from "../theme/loadable";
import { MenuButton } from "../theme/MenuButton";
import { PixelIcon } from "../theme/PixelIcon";
import { listKey } from "../theme/controls-nav";
import type { IconName } from "../theme/icons";
import { useComputedValue, useSignalValue } from "../theme/use-signal";

/** The icon of each kind of tab. */
export const TAB_ICON: Readonly<Record<TabKind, IconName>> = { artboard: "board", prefab: "prefab", source: "code", script: "script", sprite: "sprite" };

/** What a kind of tab is called, for assistive technology. */
export const KIND_NAME: Readonly<Record<TabKind, string>> = { artboard: "artboard", prefab: "prefab", source: ".grd source", script: "script", sprite: "sprite" };

/** The tab context menu and Quick open: loaded when the browser is idle, and at the latest when one opens. */
export const docTabMenusChunk = loadable(() => import("./DocTabMenus"));

/** Whether a tab's file has unsaved changes. */
export function dirtyOf(editor: Editor, t: DocTab): boolean {
  const p = editor.project.value;
  if (t.kind === "script") {
    const s = p.scripts.value.get(t.name);
    return s !== undefined && s.text !== s.saved;
  }
  const d = p.docs.value.find((x) => x.path === t.doc);
  return d?.dirty.value ?? false;
}

/**
 * The document tab strip (an IDE's editor tabs): every open artboard, prefab, `.grd` source, script and sprite, in one row.
 *
 * - Click activates; a preview tab (italic) is replaced by the next preview; double-click keeps it. Middle-click closes.
 * - Drag a tab to reorder it (pinned tabs stay in their segment at the left).
 * - The context menu (right click, Shift+F10 or the menu key) closes others, to the right, saved, all; pins; copies the path.
 * - Keyboard: arrows, Home and End move and activate (a `tablist`), Delete closes, Enter keeps a preview. Globally Alt+W closes,
 *   Alt+Shift+T reopens, Alt+PageUp/PageDown switch, Alt+Shift+PageUp/PageDown move, Ctrl+P opens anything by name.
 * - Overflowing tabs scroll with the wheel; the active one is kept in view; the "more" button lists every open tab.
 */
export function DocTabs() {
  const editor = useEditor();
  const list = useSignalValue(editor.tabs.list);
  const active = useSignalValue(editor.tabs.active);
  const quickOpen = useSignalValue(editor.quickOpen);
  const dirty = useComputedValue(() => editor.tabs.list.value.map((t) => (dirtyOf(editor, t) ? "1" : "0")).join(""), [editor]);
  const strip = useRef<HTMLDivElement>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const dragId = useRef<string | null>(null);
  const menus = useLoaded(docTabMenusChunk, menu === null && !quickOpen);

  // Keep the active tab in view.
  useEffect(() => {
    const el = active === null ? undefined : refs.current.get(active);
    const box = strip.current;
    if (el === undefined || box === null) return;
    const l = el.offsetLeft;
    const r = l + el.offsetWidth;
    if (l < box.scrollLeft) box.scrollLeft = l;
    else if (r > box.scrollLeft + box.clientWidth) box.scrollLeft = r - box.clientWidth;
  }, [active, list]);

  const focusTab = (id: string) => refs.current.get(id)?.focus();
  const onKey = (e: KeyboardEvent, t: DocTab, i: number) => {
    if (e.key === "Delete") {
      e.preventDefault();
      const next = list[i + 1] ?? list[i - 1];
      editor.closeTab(t.id);
      if (next !== undefined) requestAnimationFrame(() => focusTab(next.id));
      return;
    }
    if (e.key === "Enter" && t.preview) {
      e.preventDefault();
      editor.tabs.keep(t.id);
      return;
    }
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setMenu({ id: t.id, x: r.left, y: r.bottom });
      return;
    }
    const n = listKey(e.key, i, list.length, "horizontal");
    if (n < 0) return;
    e.preventDefault();
    const to = list[n]!;
    editor.tabs.activate(to.id);
    focusTab(to.id);
  };

  const dropIndex = (e: DragEvent, i: number): number => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return e.clientX < r.left + r.width / 2 ? i : i + 1;
  };

  return (
    <div className="doctabs">
      <div
        ref={strip}
        className="doctabs-strip"
        role="tablist"
        aria-label="Open documents"
        onWheel={(e) => {
          if (strip.current !== null && Math.abs(e.deltaY) > Math.abs(e.deltaX)) strip.current.scrollLeft += e.deltaY;
        }}
      >
        {list.map((t, i) => {
          const on = t.id === active;
          const isDirty = dirty[i] === "1";
          const label = tabLabel(t);
          const name = `${label}, ${KIND_NAME[t.kind]}${t.preview ? ", preview" : ""}${t.pinned ? ", pinned" : ""}${isDirty ? ", unsaved changes" : ""}`;
          return (
            <button
              key={t.id}
              ref={(el) => {
                if (el) refs.current.set(t.id, el);
                else refs.current.delete(t.id);
              }}
              type="button"
              role="tab"
              id={tabDomId(t.id)}
              aria-selected={on}
              aria-controls={on ? (t.kind === "script" || t.kind === "source" ? "code-panel" : t.kind === "sprite" ? "draw-panel" : "stage-panel") : undefined}
              aria-label={name}
              title={t.kind === "script" || t.kind === "source" ? t.name : `${t.name} (${KIND_NAME[t.kind]} in ${t.doc ?? ""})`}
              tabIndex={on || (active === null && i === 0) ? 0 : -1}
              className={`doctab${t.preview ? " preview" : ""}${t.pinned ? " pinned" : ""}${dropAt === i ? " drop-l" : ""}${dropAt === i + 1 && i === list.length - 1 ? " drop-r" : ""}`}
              draggable
              data-tab-kind={t.kind}
              onClick={() => editor.tabs.activate(t.id)}
              onDoubleClick={() => editor.tabs.keep(t.id)}
              onAuxClick={(e: MouseEvent) => {
                if (e.button === 1) {
                  e.preventDefault();
                  editor.closeTab(t.id);
                }
              }}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault();
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id: t.id, x: e.clientX, y: e.clientY });
              }}
              onKeyDown={(e) => onKey(e, t, i)}
              onDragStart={(e) => {
                dragId.current = t.id;
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", t.name);
              }}
              onDragOver={(e) => {
                if (dragId.current === null) return;
                e.preventDefault();
                setDropAt(dropIndex(e, i));
              }}
              onDragLeave={() => setDropAt(null)}
              onDrop={(e) => {
                e.preventDefault();
                const id = dragId.current;
                const to = dropIndex(e, i);
                dragId.current = null;
                setDropAt(null);
                if (id === null) return;
                const from = list.findIndex((x) => x.id === id);
                editor.tabs.move(id, from < to ? to - 1 : to);
              }}
              onDragEnd={() => {
                dragId.current = null;
                setDropAt(null);
              }}
            >
              <PixelIcon name={TAB_ICON[t.kind]} scale={1} />
              {t.pinned ? null : <span className="doctab-name">{label}</span>}
              {isDirty ? (
                <span className="doctab-dirty" aria-hidden="true">
                  *
                </span>
              ) : null}
              {t.pinned ? null : (
                <span
                  className="doctab-x"
                  aria-hidden="true"
                  title="Close (Alt+W)"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.closeTab(t.id);
                  }}
                >
                  x
                </span>
              )}
            </button>
          );
        })}
      </div>
      {list.length > 0 ? (
        <MenuButton
          label="Open documents"
          className="doctabs-more"
          wrapClassName="menu-wrap"
          searchable
          entries={list.map((t, i) => ({ kind: "item" as const, id: t.id, label: `${tabLabel(t)}${dirty[i] === "1" ? " *" : ""}`, hint: KIND_NAME[t.kind] }))}
          onPick={(id) => editor.tabs.activate(id)}
        >
          <PixelIcon name="more" scale={1} />
          <span className="sr">All open documents</span>
        </MenuButton>
      ) : null}
      {menus !== null && quickOpen ? <menus.QuickOpen editor={editor} /> : null}
      {menus !== null && menu !== null ? (
        <menus.TabMenu
          editor={editor}
          id={menu.id}
          x={menu.x}
          y={menu.y}
          onClose={() => {
            const id = menu.id;
            setMenu(null);
            focusTab(id);
          }}
          onDone={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}
