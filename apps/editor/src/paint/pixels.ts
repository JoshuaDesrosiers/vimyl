/**
 * Pixel data of a sprite frame as the paint tools see it: a grid of palette characters (their char codes), the palette those
 * characters belong to, and the lookup from a character to the palette index the atlas stores.
 *
 * The `.grd` source holds characters, so strokes edit characters and the `paintPixels` operation takes characters. The atlas holds
 * palette indices; {@link CharIndex} converts one to the other when a stroke is pushed to the screen.
 */
import type { FileNode, PaletteNode, SpriteNode } from "@griddle/lang";

/** A sprite frame: `w * h` char codes, row 0 first. */
export interface PixelGrid {
  w: number;
  h: number;
  data: Uint16Array;
}

/** A pixel position, or a movement, in whole pixels. */
export interface Pt {
  x: number;
  y: number;
}

/** A rectangle of pixels. */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The char code that stands for a pixel outside the row (a short row in a file with errors): painted as transparent when possible. */
const MISSING = 0;

/**
 * The pixel grid of frame `frame` of `sprite`, or `null` when the sprite has no such frame (an external sprite that was not
 * imported has no frames). Rows shorter than the width read as char code 0.
 *
 * @example
 * const grid = gridOf(sprite, 0);
 * grid.data[3 * grid.w + 4]; // char code at x 4, y 3
 */
export function gridOf(sprite: SpriteNode, frame: number): PixelGrid | null {
  const f = sprite.frames[frame];
  if (f === undefined || sprite.width < 1 || sprite.height < 1) return null;
  const { width: w, height: h } = sprite;
  const data = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = f.rows[y] ?? "";
    for (let x = 0; x < w; x++) data[y * w + x] = x < row.length ? row.charCodeAt(x) : MISSING;
  }
  return { w, h, data };
}

/** One color of a palette as the paint UI shows it. */
export interface PaintColor {
  /** The palette character. */
  char: string;
  /** `#rrggbb` or `#rrggbbaa`, or `null` for `transparent`. */
  color: string | null;
}

/** A palette as the paint tools use it. */
export interface PaintPalette {
  name: string;
  colors: readonly PaintColor[];
  /** The first transparent character: what erasing paints. `null` when the palette has none. */
  transparent: string | null;
}

/**
 * The palette a sprite draws with: the one it names, or the first palette of the file (what the renderer does).
 *
 * @example
 * const pal = paletteFor(file, sprite); // { name: "sweetie", colors: [...], transparent: "." }
 */
export function paletteFor(file: FileNode, sprite: SpriteNode): PaintPalette | null {
  let found: PaletteNode | null = null;
  for (const d of file.decls) {
    if (d.kind !== "palette") continue;
    if (sprite.palette === null || d.name === sprite.palette) {
      found = d;
      break;
    }
  }
  return found === null ? null : toPaintPalette(found);
}

/** A palette declaration as the paint UI uses it. */
export function toPaintPalette(node: PaletteNode): PaintPalette {
  const colors = node.entries.map((e) => ({ char: e.char, color: e.color === "transparent" ? null : e.color }));
  const clear = colors.find((c) => c.color === null);
  return { name: node.name, colors, transparent: clear === undefined ? null : clear.char };
}

/** The sprite called `name`, or `null`. */
export function spriteNamed(file: FileNode, name: string): SpriteNode | null {
  for (const d of file.decls) if (d.kind === "sprite" && d.name === name) return d;
  return null;
}

/**
 * Character to atlas index. Built from the render palette (`chars` and `indices`, see `PaletteData`), indexed by char code, so a
 * lookup is one array read. An unknown character reads as 0 (transparent).
 *
 * @example
 * const table = new CharIndex(assets.palettes[slot]);
 * table.of(".".charCodeAt(0)); // 0
 */
export class CharIndex {
  readonly table = new Uint8Array(0x10000);

  constructor(palette: { chars: string; indices: readonly number[] }) {
    for (let i = 0; i < palette.chars.length; i++) this.table[palette.chars.charCodeAt(i)] = palette.indices[i]!;
  }

  /** The atlas index of the char code. */
  of(code: number): number {
    return this.table[code & 0xffff]!;
  }
}
