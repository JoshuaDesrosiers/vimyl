import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { constrain, formatNumber, parseNumber, scrubValue, stepValue, type NumberRules } from "./scrub";

/** Props of {@link NumberField}. */
export interface NumberFieldProps extends NumberRules {
  /** Accessible name. */
  label: string;
  /** The value, or `null` when several selected things disagree (shown as an em dash). */
  value: number | null;
  /** The text before the input, which is also the scrub handle (a letter such as `x`, or the field's glyph). */
  prefix?: string | undefined;
  disabled?: boolean | undefined;
  /** Called with each new value while stepping, scrubbing or after typing. */
  onChange(value: number): void;
  /** A scrub (drag) starts or ends: the caller coalesces the edits in between into one undo step. */
  onGesture?: ((phase: "start" | "end") => void) | undefined;
  /** The tooltip. */
  title?: string | undefined;
}

/**
 * A numeric input (`role="spinbutton"`): type a value and press Enter or leave the field, press the arrow keys (Shift for
 * ten steps), or drag the prefix sideways to scrub. Values are clamped to `min` and `max`, and rounded for `int`. A bad
 * entry is rejected and the field goes back to the last good value. Several different values show an em dash.
 *
 * @example
 * <NumberField label="speed" value={48} min={0} max={200} onChange={set} />
 */
export function NumberField({ label, value, prefix, disabled, min, max, step, int, title, onChange, onGesture }: NumberFieldProps) {
  const rules: NumberRules = { min, max, step, int };
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useRef<{ x: number; start: number } | null>(null);
  const shown = draft ?? (value === null ? "" : formatNumber(value));

  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // A new value from outside (undo, another panel) replaces the text being typed only when the field is not being edited.
    if (draft !== null && document.activeElement !== input.current) setDraft(null);
  }, [value, draft]);

  const commit = (text: string) => {
    const n = parseNumber(text);
    setDraft(null);
    if (n === null) return;
    const v = constrain(n, rules);
    if (v !== value) onChange(v);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit(e.currentTarget.value);
    } else if (e.key === "Escape") {
      setDraft(null);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const base = parseNumber(e.currentTarget.value) ?? value ?? 0;
      const v = stepValue(base, e.key === "ArrowUp" ? 1 : -1, rules, e.shiftKey);
      setDraft(null);
      onChange(v);
    }
  };

  const onDown = (e: PointerEvent<HTMLSpanElement>) => {
    if (disabled === true) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrub.current = { x: e.clientX, start: value ?? parseNumber(shown) ?? 0 };
    onGesture?.("start");
  };
  const onMove = (e: PointerEvent<HTMLSpanElement>) => {
    const s = scrub.current;
    if (s === null) return;
    const v = scrubValue(s.start, e.clientX - s.x, rules, { coarse: e.shiftKey, fine: e.altKey });
    onChange(v);
  };
  const onUp = () => {
    if (scrub.current === null) return;
    scrub.current = null;
    onGesture?.("end");
  };

  return (
    <div className="inp-pre" title={title}>
      {prefix !== undefined ? (
        <span aria-hidden="true" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          {prefix}
        </span>
      ) : null}
      <input
        ref={input}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-label={label}
        aria-valuenow={value ?? undefined}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={value === null ? "mixed values" : undefined}
        placeholder={value === null ? "\u2014" : undefined}
        disabled={disabled}
        value={shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => (draft !== null ? commit(e.currentTarget.value) : undefined)}
        onKeyDown={onKey}
      />
    </div>
  );
}
