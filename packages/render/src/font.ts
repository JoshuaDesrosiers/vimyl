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
  readonly glyphW: number;
  readonly glyphH: number;
  readonly advance: number;
  readonly x: number;
  readonly y: number;
  /** Glyph number of every char code 0..127, worked out once: the char's own glyph, else (lowercase) the capital's, else `?`'s (or glyph 0). */
  readonly #table = new Uint16Array(128);

  constructor(data: FontData) {
    this.glyphW = data.glyphW;
    this.glyphH = data.glyphH;
    this.advance = data.advance;
    this.x = data.x;
    this.y = data.y;
    const chars = data.chars;
    const q = Math.max(0, chars.indexOf("?"));
    for (let c = 0; c < 128; c++) {
      let g = chars.indexOf(String.fromCharCode(c));
      if (g < 0 && c >= 97 && c <= 122) g = chars.indexOf(String.fromCharCode(c - 32));
      this.#table[c] = g < 0 ? q : g;
    }
  }

  /**
   * Glyph number for a char code: the glyph of that char, else (lowercase) the capital's glyph, else `?` (or the first glyph).
   * The built-in font has capitals only, so there every lowercase letter draws its capital.
   */
  glyph(code: number): number {
    return this.#table[code < 128 ? code : 0]!;
  }
  /** Width of `text` in pixels (`0` for the empty string). */
  width(text: string): number {
    return text.length === 0 ? 0 : text.length * this.advance - (this.advance - this.glyphW);
  }
}
