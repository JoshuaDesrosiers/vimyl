import { useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Typeahead, isTypeaheadKey, scrollToRow, siblingsToExpand, treeKey, virtualWindow, type NavRow } from "./tree-nav";

/** A visible row of a {@link Tree}. */
export interface TreeItem extends NavRow {
  selected: boolean;
  /** Position among the siblings (1-based) and their count, for `aria-posinset` / `aria-setsize`. */
  posInSet: number;
  setSize: number;
  /** The row's contents (icon, id, tail badges). */
  content: ReactNode;
  /** Plain-text name for assistive technology; defaults to the label. */
  name?: string;
}

/** Modifier keys held while selecting. */
export interface SelectMods {
  /** Shift: extend the selection from the anchor. */
  extend: boolean;
  /** Ctrl or Cmd: toggle this row. */
  toggle: boolean;
}

/** Props of {@link Tree}. */
export interface TreeProps {
  /** Accessible name of the tree. */
  label: string;
  items: readonly TreeItem[];
  /** The row that is in the tab order (roving tabindex). `null` makes the first row so. */
  focusedId: string | null;
  multiselectable?: boolean;
  onFocusChange(id: string): void;
  onSelect(id: string, mods: SelectMods): void;
  onToggle(id: string, expand: boolean): void;
  /** Enter on a row. */
  onActivate?(id: string): void;
  onSelectAll?(): void;
  /** Extra attributes per row: drag and drop handlers, context menu. */
  rowProps?(item: TreeItem): HTMLAttributes<HTMLDivElement>;
  /** Called for keys the tree does not use (Delete, F2, Alt+arrows). Return true when handled. */
  onKeyDown?(e: KeyboardEvent, id: string): boolean;
  /** Row height in px. Default 24. */
  rowHeight?: number;
  /** Rows beyond this count are virtualized. Default 200. */
  virtualizeAbove?: number;
  /** Viewport height used for the window while virtualizing. Default 480. */
  viewportHeight?: number;
}

/**
 * The WAI-ARIA tree pattern: `role="tree"` with flat `treeitem` rows (`aria-level`, `aria-posinset`, `aria-setsize`,
 * `aria-expanded`, `aria-selected`), roving tabindex, arrow keys, Home and End, type-to-select, and expand and collapse
 * with Left and Right. More than `virtualizeAbove` rows are virtualized: only the window around the scroll position
 * (and the focused row) is in the DOM, and the ARIA positions stay correct.
 *
 * @example
 * <Tree label="Scene hierarchy" items={rows} focusedId={focus} onFocusChange={setFocus} onSelect={select} onToggle={toggle} />
 */
export function Tree({
  label,
  items,
  focusedId,
  multiselectable = false,
  onFocusChange,
  onSelect,
  onToggle,
  onActivate,
  onSelectAll,
  rowProps,
  onKeyDown,
  rowHeight = 24,
  virtualizeAbove = 200,
  viewportHeight = 480,
}: TreeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const pendingFocus = useRef<string | null>(null);
  const type = useRef(new Typeahead());
  const [scrollTop, setScrollTop] = useState(0);
  const virtual = items.length > virtualizeAbove;

  const focusIndex = useMemo(() => {
    const i = focusedId === null ? -1 : items.findIndex((r) => r.id === focusedId);
    return i < 0 ? 0 : i;
  }, [items, focusedId]);
  const tabbableId = items[focusIndex]?.id ?? null;

  // Move DOM focus after the render that made the target row's tabindex 0 (and mounted it, when virtualized).
  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    const el = rows.current.get(id);
    if (el) {
      pendingFocus.current = null;
      el.focus();
    }
  });

  const win = virtual ? virtualWindow(items.length, rowHeight, scrollTop, viewportHeight) : { start: 0, end: items.length };
  const rendered: number[] = [];
  for (let i = win.start; i < win.end; i++) rendered.push(i);
  if (virtual && (focusIndex < win.start || focusIndex >= win.end) && items.length > 0) rendered.push(focusIndex);

  useEffect(() => {
    const el = ref.current;
    if (virtual && el && pendingFocus.current !== null) {
      const i = items.findIndex((r) => r.id === pendingFocus.current);
      if (i >= 0) el.scrollTop = scrollToRow(i, rowHeight, el.scrollTop, el.clientHeight || viewportHeight);
    }
  });

  const moveFocus = (id: string, extend: boolean) => {
    pendingFocus.current = id;
    onFocusChange(id);
    const el = ref.current;
    if (virtual && el) {
      const i = items.findIndex((r) => r.id === id);
      if (i >= 0) {
        const top = scrollToRow(i, rowHeight, el.scrollTop, el.clientHeight || viewportHeight);
        if (top !== el.scrollTop) {
          el.scrollTop = top;
          setScrollTop(top);
        }
      }
    }
    onSelect(id, { extend, toggle: false });
  };

  const handleKey = (e: KeyboardEvent, item: TreeItem, at: number) => {
    if (onKeyDown?.(e, item.id) === true) return;
    if (e.key === "*") {
      e.preventDefault();
      for (const id of siblingsToExpand(items, at)) onToggle(id, true);
      return;
    }
    if (isTypeaheadKey(e)) {
      const i = type.current.type(e.key, at, items.map((r) => r.label), Date.now());
      if (i >= 0) {
        e.preventDefault();
        moveFocus(items[i]!.id, false);
      }
      return;
    }
    const a = treeKey(items, at, e.key, e.shiftKey, e.ctrlKey || e.metaKey);
    switch (a.kind) {
      case "focus":
        e.preventDefault();
        moveFocus(a.id, a.extend);
        break;
      case "toggle":
        e.preventDefault();
        onToggle(a.id, a.expand);
        break;
      case "activate":
        e.preventDefault();
        if (e.key === " ") onSelect(a.id, { extend: e.shiftKey, toggle: e.ctrlKey || e.metaKey });
        else onActivate?.(a.id);
        break;
      case "selectAll":
        e.preventDefault();
        onSelectAll?.();
        break;
      case "none":
        break;
    }
  };

  const onClick = (e: MouseEvent, item: TreeItem) => {
    onFocusChange(item.id);
    onSelect(item.id, { extend: e.shiftKey, toggle: e.ctrlKey || e.metaKey });
  };

  return (
    <div
      ref={ref}
      role="tree"
      aria-label={label}
      aria-multiselectable={multiselectable || undefined}
      className={virtual ? "tree-viewport virtual" : "tree-viewport"}
      style={virtual ? { maxHeight: viewportHeight } : undefined}
      onScroll={virtual ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
    >
      <div style={virtual ? { height: items.length * rowHeight, position: "relative" } : undefined}>
        {rendered.map((i) => {
          const item = items[i]!;
          const extra = rowProps?.(item) ?? {};
          const { className: extraClass, style: extraStyle, ...rest } = extra;
          return (
            <div
              key={item.id}
              ref={(el) => {
                if (el) rows.current.set(item.id, el);
                else rows.current.delete(item.id);
              }}
              role="treeitem"
              aria-level={item.depth + 1}
              aria-posinset={item.posInSet}
              aria-setsize={item.setSize}
              aria-expanded={item.expandable ? item.expanded : undefined}
              aria-selected={item.selected}
              aria-label={item.name}
              tabIndex={item.id === tabbableId ? 0 : -1}
              data-tree-id={item.id}
              className={`row ${extraClass ?? ""}`}
              style={{
                paddingLeft: 10 + item.depth * 16,
                ...(virtual ? { position: "absolute", top: i * rowHeight, left: 0, right: 0, height: rowHeight } : {}),
                ...extraStyle,
              }}
              onClick={(e) => onClick(e, item)}
              onKeyDown={(e) => handleKey(e, item, i)}
              {...rest}
            >
              {item.expandable ? (
                <span
                  className="tree-twisty"
                  aria-hidden="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(item.id, !item.expanded);
                  }}
                >
                  {item.expanded ? "-" : "+"}
                </span>
              ) : (
                <span className="tree-twisty spacer" aria-hidden="true" />
              )}
              {item.content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
