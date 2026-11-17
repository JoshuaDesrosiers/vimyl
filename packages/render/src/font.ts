/**
 * Bitmap fonts: where a font's glyph strip lives in the atlas and how to find a character's glyph.
 * The built-in font's glyph pixels are in mite.ts (tooling).
 */

/** Where a font lives in the atlas and how to find a character's glyph. */
export interface FontData {
  name: string;
  /** Characters of the strip, in order. */
  chars: string;
  glyphW: number;
  glyphH: number;
  advance: number;
  /** Atlas position of glyph 0. Glyph `i` is at `x + i * glyphW`. */
  x: number;
  y: number;
}

/**
 * A font ready for drawing. Lookup is by char code into a small table, so drawing a string
 * does not allocate.
 */
export class BitmapFont {
  readonly name: string;
  readonly glyphW: number;
  readonly glyphH: number;
  readonly advance: number;
  readonly x: number;
  readonly y: number;
  /** Glyph number by char code (0..127), -1 for none. */
  #table = new Int16Array(128).fill(-1);
  #fallback: number;

  constructor(data: FontData) {
    this.name = data.name;
    this.glyphW = data.glyphW;
    this.glyphH = data.glyphH;
    this.advance = data.advance;
    this.x = data.x;
    this.y = data.y;
    for (let i = 0; i < data.chars.length; i++) {
      const code = data.chars.charCodeAt(i);
      if (code < 128) this.#table[code] = i;
    }
    const q = data.chars.indexOf("?");
    this.#fallback = q >= 0 ? q : 0;
  }

  /** Glyph number for a char code: lowercase folds to uppercase, unknown characters give `?`. */
  glyph(code: number): number {
    if (code >= 97 && code <= 122) code -= 32;
    const g = code < 128 ? this.#table[code]! : -1;
    return g >= 0 ? g : this.#fallback;
  }

  /** Width of `text` in pixels (`0` for the empty string). */
  width(text: string): number {
    return text.length === 0 ? 0 : text.length * this.advance - (this.advance - this.glyphW);
  }
}
