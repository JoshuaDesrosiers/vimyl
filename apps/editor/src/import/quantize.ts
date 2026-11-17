/**
 * Quantizing images to palettes: nearest color in the active palette, or a new palette made of the image's own colors.
 *
 * Pixel art has no half transparency: a pixel with alpha below 128 is transparent (the rule of `@griddle/render`'s `parseColor`).
 * Distances use the integer "redmean" weighting, which tracks perceived difference better than plain RGB distance and needs no floats.
 */
import { parseColor } from "@griddle/render";
import type { PaletteSpec } from "./types";

/** Packed `r | g << 8 | b << 16 | 0xff000000` of an opaque color. */
export function packOpaque(r: number, g: number, b: number): number {
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

/** `#rrggbb` of a packed color. */
export function hexOf(c: number): string {
  const h = (n: number) => n.toString(16).padStart(2, "0");
  return `#${h(c & 255)}${h((c >>> 8) & 255)}${h((c >>> 16) & 255)}`;
}

/**
 * The perceptual distance between two opaque colors, as an integer (only the order matters).
 *
 * @example
 * colorDistance(packOpaque(0, 0, 0), packOpaque(255, 255, 255)); // large
 */
export function colorDistance(a: number, b: number): number {
  const dr = (a & 255) - (b & 255);
  const dg = ((a >>> 8) & 255) - ((b >>> 8) & 255);
  const db = ((a >>> 16) & 255) - ((b >>> 16) & 255);
  const mean = ((a & 255) + (b & 255)) >> 1;
  return (((512 + mean) * dr * dr) >> 8) + 4 * dg * dg + (((767 - mean) * db * db) >> 8);
}

/** A palette ready for matching: its opaque colors with their characters, and the character that means transparent. */
export interface MatchPalette {
  chars: string[];
  colors: number[];
  transparent: string | null;
}

/** Prepares a palette spec for matching. Entries with an alpha below 128 count as transparent. */
export function matchPalette(spec: PaletteSpec): MatchPalette {
  const chars: string[] = [];
  const colors: number[] = [];
  let transparent: string | null = null;
  for (const e of spec.entries) {
    const c = parseColor(e.color);
    if (c === null || c === 0) {
      transparent ??= e.char;
    } else {
      chars.push(e.char);
      colors.push(c);
    }
  }
  return { chars, colors, transparent };
}

/** The index in `palette.colors` of the color nearest to `c`. The palette must have a color. */
export function nearest(palette: MatchPalette, c: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < palette.colors.length; i++) {
    const d = colorDistance(c, palette.colors[i]!);
    if (d < bestD) {
      bestD = d;
      best = i;
      if (d === 0) break;
    }
  }
  return best;
}

/**
 * The distinct opaque colors of RGBA images, in order of first appearance, and whether any pixel is transparent.
 *
 * @example
 * const { colors, hasAlpha } = uniqueColors([rgba]);
 */
export function uniqueColors(images: readonly Uint8Array[]): { colors: number[]; hasAlpha: boolean } {
  const seen = new Set<number>();
  const colors: number[] = [];
  let hasAlpha = false;
  for (const px of images) {
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3]! < 128) {
        hasAlpha = true;
        continue;
      }
      const c = packOpaque(px[i]!, px[i + 1]!, px[i + 2]!);
      if (!seen.has(c)) {
        seen.add(c);
        colors.push(c);
      }
    }
  }
  return { colors, hasAlpha };
}

/** Luma on a 0..255 scale, integer weights. */
function luma(c: number): number {
  return (((c & 255) * 299 + ((c >>> 8) & 255) * 587 + ((c >>> 16) & 255) * 114) / 1000) | 0;
}

/** The characters a made-up palette hands out after `k` (darkest) and `w` (lightest): common letters first, then the rest. */
const POOL = "rgbypcsnomdlfhutxaeijqvz23456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+*=~@$%&!?:;<>^|_0";

/**
 * A palette made of the given colors: `.` is transparent when the image has transparent pixels, the darkest color is `k` and the
 * lightest `w` (the names the example palettes use), and the rest take letters in order of first appearance.
 *
 * @example
 * const spec = paletteFromColors("ghost", [packOpaque(0, 0, 0), packOpaque(255, 255, 255)], true);
 * // . transparent, k #000000, w #ffffff
 */
export function paletteFromColors(name: string, colors: readonly number[], hasAlpha: boolean): PaletteSpec {
  const entries: { char: string; color: string }[] = [];
  if (hasAlpha) entries.push({ char: ".", color: "transparent" });
  if (colors.length === 0) return { name, entries };
  const byLuma = [...colors].sort((a, b) => luma(a) - luma(b));
  const dark = byLuma[0]!;
  const light = byLuma[byLuma.length - 1]!;
  const named = new Map<number, string>();
  named.set(dark, "k");
  if (light !== dark) named.set(light, "w");
  const taken = new Set(named.values());
  let next = 0;
  for (const c of colors) {
    let ch = named.get(c);
    if (ch === undefined) {
      while (taken.has(POOL[next]!)) next++;
      ch = POOL[next++]!;
      taken.add(ch);
    }
    entries.push({ char: ch, color: hexOf(c) });
  }
  return { name, entries };
}

/** The result of mapping an image to a palette. */
export interface QuantizedImage {
  /** One string per row of palette characters. */
  rows: string[];
  /** Pixels whose color was not in the palette and was replaced by the nearest one. */
  changed: number;
}

/**
 * Maps RGBA pixels to palette characters. A color that is in the palette keeps its character; any other takes the nearest color's.
 * Transparent pixels become the palette's transparent character (the nearest-darkest color when it has none).
 *
 * @example
 * const { rows } = quantizeImage(rgba, 12, 12, matchPalette(spec));
 */
export function quantizeImage(rgba: Uint8Array, w: number, h: number, palette: MatchPalette): QuantizedImage {
  const cache = new Map<number, string>();
  const exact = new Map<number, string>();
  palette.colors.forEach((c, i) => {
    if (!exact.has(c)) exact.set(c, palette.chars[i]!);
  });
  const rows: string[] = [];
  let changed = 0;
  const empty = palette.transparent ?? palette.chars[nearest(palette, 0xff000000)] ?? " ";
  for (let y = 0; y < h; y++) {
    const row: string[] = [];
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (rgba[o + 3]! < 128) {
        row.push(empty);
        continue;
      }
      const c = packOpaque(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!);
      let ch = exact.get(c) ?? cache.get(c);
      if (ch === undefined) {
        ch = palette.chars[nearest(palette, c)]!;
        cache.set(c, ch);
      }
      if (!exact.has(c)) changed++;
      row.push(ch);
    }
    rows.push(row.join(""));
  }
  return { rows, changed };
}
