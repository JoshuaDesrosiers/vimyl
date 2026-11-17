/**
 * Number editing as pure functions: parsing, formatting, stepping and drag-to-scrub. The number field component only
 * connects them to pointer and key events.
 */

/** What constrains a number. */
export interface NumberRules {
  min?: number | undefined;
  max?: number | undefined;
  /** Increment of arrow keys and of one scrub pixel. Default 1. */
  step?: number | undefined;
  /** Whole numbers only. */
  int?: boolean | undefined;
}

/** Clamps `v` into the rules' range and, for `int`, rounds it. NaN becomes the lower bound or 0. */
export function constrain(v: number, rules: NumberRules): number {
  let n = Number.isFinite(v) ? v : (rules.min ?? 0);
  if (rules.int === true) n = Math.round(n);
  if (rules.min !== undefined && n < rules.min) n = rules.min;
  if (rules.max !== undefined && n > rules.max) n = rules.max;
  return n;
}

/** Removes floating point noise (`0.1 + 0.2`) by rounding to `places` decimals. */
export function tidy(v: number, places = 6): number {
  const f = 10 ** places;
  return Math.round(v * f) / f;
}

/**
 * Reads a number the user typed: digits with an optional sign and decimal point. Returns `null` for anything else
 * (empty, letters, `1e3`, `NaN`), so a bad entry is rejected rather than turned into 0.
 *
 * @example
 * parseNumber(" -1.5 "); // -1.5
 * parseNumber("abc"); // null
 */
export function parseNumber(text: string): number | null {
  const s = text.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Formats a number for a field: no float noise, no trailing zeros. */
export function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return "";
  const t = tidy(v, 4);
  return Object.is(t, -0) ? "0" : String(t);
}

/** The value after one arrow key press. `big` (Shift) moves ten steps. */
export function stepValue(v: number, dir: 1 | -1, rules: NumberRules, big = false): number {
  const step = rules.step ?? 1;
  return constrain(tidy(v + dir * step * (big ? 10 : 1)), rules);
}

/**
 * The value while scrubbing: the value at the start plus the pointer travel in pixels times the step. Holding Shift
 * (`coarse`) multiplies the speed by ten, Alt (`fine`) divides it by ten.
 */
export function scrubValue(start: number, dx: number, rules: NumberRules, mods: { coarse?: boolean; fine?: boolean } = {}): number {
  const step = rules.step ?? 1;
  const speed = mods.coarse === true ? 10 : mods.fine === true ? 0.1 : 1;
  const raw = start + Math.round(dx) * step * speed;
  return constrain(tidy(raw), rules);
}
