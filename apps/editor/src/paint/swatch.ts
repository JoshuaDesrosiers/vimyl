/**
 * Swatch helpers: the ink that reads on a color, and the accessible name of a swatch.
 */
import { contrastRatio } from "@griddle/a11y";
import { parseColor } from "@griddle/render";
import type { PaintColor } from "./pixels";

/**
 * Black or white, whichever reads better on the color: the character printed on a swatch. Transparent swatches (a dither of white and
 * black) get white.
 *
 * @example
 * inkFor("#f4f4f4"); // "#000"
 */
export function inkFor(color: string | null): string {
  const c = color === null ? null : parseColor(color);
  if (c === null || c === 0) return "#fff";
  return contrastRatio(c, 0xff000000) >= contrastRatio(c, 0xffffffff) ? "#000" : "#fff";
}

/** The accessible name of a swatch: character, color, and the number key when it has one. */
export function swatchLabel(c: PaintColor, key: number | null): string {
  return `${c.char} ${c.color ?? "transparent"}${key === null ? "" : `, key ${key}`}`;
}