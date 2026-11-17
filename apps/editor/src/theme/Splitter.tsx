import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { splitterDrag, splitterKey } from "./controls-nav";

/** Props of {@link Splitter}. */
export interface SplitterProps {
  /** Accessible name, for example "Resize left panel". */
  label: string;
  value: number;
  min: number;
  max: number;
  onChange(value: number): void;
  /** Called when a drag or key press is finished (the layout saves the sizes then). */
  onCommit?(value: number): void;
  /** True when growing the panel means moving the pointer left (the right-hand panel). */
  invert?: boolean;
  orientation?: "vertical" | "horizontal";
  /** Pixels per arrow key press. Default 8; Shift multiplies by 4. */
  step?: number;
}

/**
 * A resizable-panel handle: `role="separator"` with `aria-valuenow`, focusable, operable with arrow keys, Home, End
 * (Shift for larger steps) and with a pointer drag. Sizes are whole pixels.
 *
 * @example
 * <Splitter label="Resize left panel" value={264} min={180} max={480} onChange={setLeft} />
 */
export function Splitter({ label, value, min, max, onChange, onCommit, invert = false, orientation = "vertical", step = 8 }: SplitterProps) {
  const drag = useRef<{ start: number; from: number; id: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const horizontal = orientation === "horizontal";

  const onKey = (e: KeyboardEvent) => {
    const next = splitterKey(e.key, value, min, max, step, e.shiftKey, invert);
    if (next === null) return;
    e.preventDefault();
    if (next !== value) onChange(next);
    onCommit?.(next);
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { start: horizontal ? e.clientY : e.clientX, from: value, id: e.pointerId };
    setDragging(true);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (d === null) return;
    onChange(splitterDrag(d.from, (horizontal ? e.clientY : e.clientX) - d.start, min, max, invert));
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    if (d === null) return;
    drag.current = null;
    setDragging(false);
    onCommit?.(splitterDrag(d.from, (horizontal ? e.clientY : e.clientX) - d.start, min, max, invert));
  };

  return (
    <div
      role="separator"
      aria-orientation={horizontal ? "horizontal" : "vertical"}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className={horizontal ? "splitter h" : "splitter"}
      data-dragging={dragging}
      onKeyDown={onKey}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    />
  );
}
