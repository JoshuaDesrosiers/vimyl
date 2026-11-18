import { useRef } from "react";
import type { MenuEntry } from "./Menu";
import { menuChunk, useOutsideClose } from "./MenuButton";
import { useLoaded } from "./loadable";

/** Props of {@link ContextMenu}. */
export interface ContextMenuProps {
  label: string;
  /** Viewport coordinates of the pointer (or of the row, for the keyboard). */
  x: number;
  y: number;
  entries: readonly MenuEntry[];
  searchable?: boolean;
  onPick(id: string): void;
  /** Escape, Tab or an outside press. The owner puts focus back where it was. */
  onClose(): void;
}

/**
 * A context menu: a `menu` placed at a point. Opened by the context-menu key, Shift+F10 or a right click.
 * It renders in a portal ({@link FloatingLayer}) above every panel, flips and shifts to stay inside the window,
 * and scrolls when taller than the room left.
 *
 * @example
 * <ContextMenu label="Node" x={120} y={80} entries={entries} onPick={run} onClose={close} />
 */
export function ContextMenu({ label, x, y, entries, searchable, onPick, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useOutsideClose(ref, true, onClose);
  const menu = useLoaded(menuChunk, false);
  if (menu === null) return null;
  return (
    <menu.FloatingMenu anchor={{ x, y }} layerRef={ref} label={label} entries={entries} searchable={searchable} onPick={onPick} onClose={onClose} />
  );
}
