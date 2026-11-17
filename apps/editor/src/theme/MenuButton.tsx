import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Menu, type MenuEntry } from "./Menu";

/** Closes `onClose` on a pointer press outside `ref`. */
export function useOutsideClose(ref: { current: HTMLElement | null }, active: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!active) return;
    const onDown = (e: PointerEvent | MouseEvent) => {
      if (ref.current !== null && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [ref, active, onClose]);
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
  /** `above` opens the menu upward (the Add component button sits at the bottom of the inspector). */
  placement?: "below" | "above";
  className?: string;
  /** Extra class of the popup (position overrides). */
  menuClassName?: string;
  disabled?: boolean;
}

/**
 * A button that opens a `menu` (`aria-haspopup="menu"`, `aria-expanded`). Escape or a click outside closes it and
 * returns focus to the button; picking a command closes it too.
 *
 * @example
 * <MenuButton label="File" entries={entries} onPick={run}>File</MenuButton>
 */
export function MenuButton({ label, children, entries, onPick, searchable, placement = "below", className = "btn sm", menuClassName, disabled }: MenuButtonProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  useOutsideClose(wrap, open, () => setOpen(false));
  return (
    <span ref={wrap} style={{ position: "relative", display: "inline-block" }}>
      <button ref={button} type="button" className={className} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled} onClick={() => setOpen((o) => !o)}>
        {children}
      </button>
      {open ? (
        <div id={id} style={{ position: "absolute", left: 0, ...(placement === "below" ? { top: "100%" } : { bottom: "100%" }), zIndex: 20 }}>
          <Menu
            label={label}
            entries={entries}
            searchable={searchable}
            className={`float ${menuClassName ?? ""}`}
            style={{ position: "static", left: "auto", right: "auto", bottom: "auto", minWidth: 200 }}
            onPick={(item) => {
              setOpen(false);
              button.current?.focus();
              onPick(item);
            }}
            onClose={close}
          />
        </div>
      ) : null}
    </span>
  );
}
