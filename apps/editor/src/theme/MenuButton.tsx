import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { MenuEntry } from "./Menu";
import { loadable, useLoaded } from "./loadable";

/** The menu list (keyboard handling, search, typeahead) is not on the path of the first frame: it loads when the browser is idle, and by the first click at the latest. */
export const menuChunk = loadable(() => import("./Menu"));

type ElRef = { current: HTMLElement | null };

/** Closes `onClose` on a pointer press outside every element in `refs` (one ref or several, e.g. a button and its portal popup). */
export function useOutsideClose(refs: ElRef | readonly ElRef[], active: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!active) return;
    const list = Array.isArray(refs) ? refs : [refs as ElRef];
    const onDown = (e: PointerEvent | MouseEvent) => {
      const t = e.target as Node;
      if (!list.some((r) => r.current !== null && r.current.contains(t))) onClose();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, onClose, ...(Array.isArray(refs) ? refs : [refs])]);
}

/** Props of {@link MenuButton}. */
export interface MenuButtonProps {
  /** Accessible name of the menu. */
  label: string;
  /** The button's contents. */
  children: ReactNode;
  entries: readonly MenuEntry[];
  onPick(id: string): void;
  searchable?: boolean;
  /** Preferred side; the menu flips to the other side when it does not fit (the Add component button sits at the bottom of the inspector). */
  placement?: "below" | "above";
  className?: string;
  /** Class of the element that wraps the button (a title bar makes it a flex item that fills the bar's height). */
  wrapClassName?: string;
  /** Extra class of the popup. */
  menuClassName?: string;
  disabled?: boolean;
}

/**
 * A button that opens a `menu` (`aria-haspopup="menu"`, `aria-expanded`). Escape or a click outside closes it and
 * returns focus to the button; picking a command closes it too. The menu renders in a portal on `document.body`
 * ({@link FloatingLayer}), so sidebars never clip or cover it, and it sizes itself to its content and to the room
 * left in the window.
 *
 * @example
 * <MenuButton label="File" entries={entries} onPick={run}>File</MenuButton>
 */
export function MenuButton({ label, children, entries, onPick, searchable, placement = "below", className = "btn sm", wrapClassName, menuClassName, disabled }: MenuButtonProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  useOutsideClose([wrap, layer], open, () => setOpen(false));
  const menu = useLoaded(menuChunk, !open);
  return (
    <span ref={wrap} className={wrapClassName} style={{ position: "relative", display: wrapClassName === undefined ? "inline-block" : undefined }}>
      <button ref={button} type="button" className={className} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled} onClick={() => setOpen((o) => !o)}>
        {children}
      </button>
      {open && menu !== null ? (
        <menu.FloatingMenu
          anchor={button}
          prefer={placement}
          layerRef={layer}
          id={id}
          label={label}
          entries={entries}
          searchable={searchable}
          className={menuClassName}
          onPick={(item) => {
            setOpen(false);
            button.current?.focus();
            onPick(item);
          }}
          onClose={close}
        />
      ) : null}
    </span>
  );
}
