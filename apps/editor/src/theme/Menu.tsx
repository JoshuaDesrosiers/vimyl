import "./categories.css";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import "./categories.css";
import { listKey } from "./controls-nav";
import { Typeahead, isTypeaheadKey } from "./tree-nav";
import { FloatingLayer, type FloatingLayerProps } from "./FloatingLayer";

/** One command of a {@link Menu}. */
export interface MenuItemSpec {
  id: string;
  label: string;
  /** A short secondary text (a shortcut, a category). */
  hint?: string;
  disabled?: boolean;
  /** Renders as a checkable item (`menuitemcheckbox`). */
  checked?: boolean;
}

/** A menu entry: a command, a titled group of commands, or a separator. */
export type MenuEntry = ({ kind: "item" } & MenuItemSpec) | { kind: "group"; label: string; className?: string; items: readonly MenuItemSpec[] } | { kind: "separator" };

/** Props of {@link Menu}. */
export interface MenuProps {
  /** Accessible name of the menu. */
  label: string;
  entries: readonly MenuEntry[];
  onPick(id: string): void;
  /** Escape, Tab or an outside click. The caller returns focus to the control that opened the menu. */
  onClose(): void;
  /** Adds a search box above the menu that filters the commands. */
  searchable?: boolean | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
}

/** The commands of `entries` whose label (or group name) contains `query`, keeping the group structure. */
export function filterMenu(entries: readonly MenuEntry[], query: string): MenuEntry[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...entries];
  const out: MenuEntry[] = [];
  for (const e of entries) {
    if (e.kind === "separator") continue;
    if (e.kind === "item") {
      if (e.label.toLowerCase().includes(q)) out.push(e);
      continue;
    }
    const groupMatches = e.label.toLowerCase().includes(q);
    const items = e.items.filter((i) => groupMatches || i.label.toLowerCase().includes(q));
    if (items.length > 0) out.push({ ...e, items });
  }
  return out;
}

function countItems(entries: readonly MenuEntry[]): number {
  let n = 0;
  for (const e of entries) n += e.kind === "item" ? 1 : e.kind === "group" ? e.items.length : 0;
  return n;
}

/**
 * A WAI-ARIA menu: `role="menu"` with `menuitem`s grouped under named groups, arrow-key navigation with wrap,
 * Home and End, type-to-select, Escape or Tab to close. With `searchable` a search box above the menu filters
 * the commands (ArrowDown moves from the box into the list) and a polite status reports how many are left.
 *
 * @example
 * <Menu label="Add component" entries={entries} onPick={add} onClose={() => setOpen(false)} searchable />
 */
export function Menu({ label, entries, onPick, onClose, searchable = false, className, style }: MenuProps) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => filterMenu(entries, query), [entries, query]);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const type = useRef(new Typeahead());
  const total = countItems(shown);

  useEffect(() => {
    if (searchable) searchRef.current?.focus();
    else itemRefs.current.find((el) => el !== null && !el.disabled)?.focus();
  }, [searchable]);

  const labels: string[] = [];
  for (const e of shown) {
    if (e.kind === "item") labels.push(e.label);
    else if (e.kind === "group") for (const i of e.items) labels.push(i.label);
  }

  const focusItem = (i: number) => itemRefs.current[i]?.focus();
  const onMenuKey = (e: KeyboardEvent) => {
    const at = itemRefs.current.findIndex((el) => el === document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === "Tab") {
      onClose();
      return;
    }
    const next = listKey(e.key, at, total);
    if (next >= 0) {
      e.preventDefault();
      if (searchable && e.key === "ArrowUp" && at === 0) searchRef.current?.focus();
      else focusItem(next);
      return;
    }
    if (!searchable && isTypeaheadKey(e)) {
      const i = type.current.type(e.key, at, labels, Date.now());
      if (i >= 0) focusItem(i);
    }
  };

  let index = 0;
  const renderItem = (it: MenuItemSpec) => {
    const i = index++;
    return (
      <button
        key={it.id}
        ref={(el) => {
          itemRefs.current[i] = el;
        }}
        type="button"
        role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
        aria-checked={it.checked}
        disabled={it.disabled}
        tabIndex={-1}
        onClick={() => onPick(it.id)}
      >
        <span>{it.label}</span>
        {it.hint !== undefined ? <span className="dim" style={{ marginLeft: "auto" }}>{it.hint}</span> : null}
      </button>
    );
  };

  return (
    <div className={`menu ${className ?? ""}`} style={style} onKeyDown={onMenuKey}>
      {searchable ? (
        <>
          <input
            ref={searchRef}
            className="inp"
            type="search"
            aria-label={`Search ${label}`}
            placeholder="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                focusItem(0);
              }
            }}
          />
          <span className="sr" role="status">{total === 0 ? "No matches" : `${total} commands`}</span>
        </>
      ) : null}
      <div role="menu" aria-label={label}>
        {shown.map((e, k) => {
          if (e.kind === "separator") return <div key={`s${k}`} role="separator" />;
          if (e.kind === "item") return renderItem(e);
          return (
            <div key={e.label} role="group" aria-label={e.label}>
              <div className={`menu-h px ${e.className ?? ""}`} aria-hidden="true">{e.label}</div>
              {e.items.map(renderItem)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Props of {@link FloatingMenu}. */
export interface FloatingMenuProps extends Omit<MenuProps, "style"> {
  anchor: FloatingLayerProps["anchor"];
  prefer?: "below" | "above";
  layerRef?: FloatingLayerProps["layerRef"];
  id?: string | undefined;
}

/**
 * A {@link Menu} in a {@link FloatingLayer}: rendered on `document.body` above every panel, flipped and shifted to stay in
 * the window, sized to its content and scrolling when taller than the room left. Lives in this lazily loaded module so the
 * floating code is not part of the editor's first load.
 */
export function FloatingMenu({ anchor, prefer, layerRef, id, className, ...menu }: FloatingMenuProps) {
  return (
    <FloatingLayer anchor={anchor} prefer={prefer} layerRef={layerRef} id={id}>
      {(fit) => <Menu {...menu} className={`float ${className ?? ""}`} style={{ position: "static", width: "max-content", minWidth: 200, maxWidth: fit.maxWidth, maxHeight: fit.maxHeight }} />}
    </FloatingLayer>
  );
}
