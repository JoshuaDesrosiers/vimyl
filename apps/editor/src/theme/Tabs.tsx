import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { listKey } from "./controls-nav";

/** One tab of a {@link Tabs} strip. */
export interface TabItem {
  id: string;
  label: ReactNode;
  /** Plain-text name for assistive technology when `label` is not text. */
  name?: string;
  /** Id of the tab panel this tab controls. */
  panelId?: string;
  /** Extra class on the tab button (`ftab`, `dtab`, ...). */
  className?: string;
}

/** Props of {@link Tabs}. */
export interface TabsProps {
  label: string;
  tabs: readonly TabItem[];
  selected: string;
  onSelect(id: string): void;
  className?: string;
}

/**
 * A WAI-ARIA tab list with roving tabindex. Arrow keys, Home and End move between tabs and select them
 * (automatic activation); only the selected tab is in the tab order.
 *
 * @example
 * <Tabs label="Open files" tabs={[{ id: "hud", label: "hud.grd" }]} selected="hud" onSelect={open} />
 */
export function Tabs({ label, tabs, selected, onSelect, className }: TabsProps) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const onKey = (e: KeyboardEvent, index: number) => {
    const next = listKey(e.key, index, tabs.length, "horizontal");
    if (next < 0) return;
    e.preventDefault();
    const t = tabs[next]!;
    onSelect(t.id);
    refs.current.get(t.id)?.focus();
  };
  const hasSelected = tabs.some((t) => t.id === selected);
  return (
    <div role="tablist" aria-label={label} className={className} style={{ display: "flex" }}>
      {tabs.map((t, i) => {
        const on = t.id === selected;
        return (
          <button
            key={t.id}
            ref={(el) => {
              if (el) refs.current.set(t.id, el);
              else refs.current.delete(t.id);
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={on}
            aria-controls={t.panelId}
            aria-label={t.name}
            tabIndex={on || (!hasSelected && i === 0) ? 0 : -1}
            className={t.className}
            onClick={() => onSelect(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
