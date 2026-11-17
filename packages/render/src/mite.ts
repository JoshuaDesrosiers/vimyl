/**
 * The built-in bitmap font, "mite": 3x5 pixel glyphs on a 4 px advance (3 px of glyph, 1 px gap).
 * Text in artboards always uses bitmap fonts. Lowercase letters draw as their uppercase glyph;
 * characters the font does not have draw as `?`.
 *
 * The glyph pixels are only needed to build an atlas (editor and export), so they live here, apart from
 * `BitmapFont` in font.ts, and a shipped game does not carry them.
 */

/** Glyph width in pixels. */
export const MITE_W = 3;
/** Glyph height in pixels. */
export const MITE_H = 5;
/** Pixels from one glyph's left edge to the next. */
export const MITE_ADVANCE = 4;

/** Rows of 3 cells per glyph, top to bottom, `#` = ink. */
const GLYPHS: Readonly<Record<string, string>> = {
  A: ".#. #.# ### #.# #.#",
  B: "##. #.# ##. #.# ##.",
  C: ".## #.. #.. #.. .##",
  D: "##. #.# #.# #.# ##.",
  E: "### #.. ##. #.. ###",
  F: "### #.. ##. #.. #..",
  G: ".## #.. #.# #.# .##",
  H: "#.# #.# ### #.# #.#",
  I: "### .#. .#. .#. ###",
  J: "..# ..# ..# #.# .#.",
  K: "#.# #.# ##. #.# #.#",
  L: "#.. #.. #.. #.. ###",
  M: "#.# ### ### #.# #.#",
  N: "##. #.# #.# #.# #.#",
  O: ".#. #.# #.# #.# .#.",
  P: "##. #.# ##. #.. #..",
  Q: ".#. #.# #.# ##. .##",
  R: "##. #.# ##. #.# #.#",
  S: ".## #.. .#. ..# ##.",
  T: "### .#. .#. .#. .#.",
  U: "#.# #.# #.# #.# ###",
  V: "#.# #.# #.# #.# .#.",
  W: "#.# #.# ### ### #.#",
  X: "#.# #.# .#. #.# #.#",
  Y: "#.# #.# .#. .#. .#.",
  Z: "### ..# .#. #.. ###",
  "0": "### #.# #.# #.# ###",
  "1": ".#. ##. .#. .#. ###",
  "2": "##. ..# .#. #.. ###",
  "3": "##. ..# .#. ..# ##.",
  "4": "#.# #.# ### ..# ..#",
  "5": "### #.. ##. ..# ##.",
  "6": ".## #.. ### #.# ###",
  "7": "### ..# .#. .#. .#.",
  "8": "### #.# ### #.# ###",
  "9": "### #.# ### ..# ##.",
  " ": "... ... ... ... ...",
  "!": ".#. .#. .#. ... .#.",
  "?": "##. ..# .#. ... .#.",
  ".": "... ... ... ... .#.",
  ",": "... ... ... .#. #..",
  ":": "... .#. ... .#. ...",
  "-": "... ... ### ... ...",
  "+": "... .#. ### .#. ...",
  "/": "..# ..# .#. #.. #..",
  "%": "#.# ..# .#. #.. #.#",
  "(": ".## #.. #.. #.. .##",
  ")": "##. ..# ..# ..# ##.",
  "[": "##. #.. #.. #.. ##.",
  "]": ".## ..# ..# ..# .##",
  "'": ".#. .#. ... ... ...",
  '"': "#.# #.# ... ... ...",
  "*": "#.# .#. ### .#. #.#",
  "=": "... ### ... ### ...",
  "<": "..# .#. #.. .#. ..#",
  ">": "#.. .#. ..# .#. #..",
  _: "... ... ... ... ###",
  "#": "#.# ### #.# ### #.#",
};

/** The characters of the font, in glyph order. Glyph `i` is `miteChars()[i]`. (A function, so the table can be tree-shaken from a shipped game.) */
export function miteChars(): string {
  return Object.keys(GLYPHS).join("");
}

/**
 * Glyph pixels for one character: `MITE_W * MITE_H` palette indices, 1 where there is ink.
 *
 * @example
 * miteGlyphPixels("A"); // Uint8Array [0,1,0, 1,0,1, 1,1,1, 1,0,1, 1,0,1]
 */
export function miteGlyphPixels(ch: string): Uint8Array {
  const rows = GLYPHS[ch];
  const out = new Uint8Array(MITE_W * MITE_H);
  if (rows === undefined) return out;
  const cells = rows.replace(/ /g, "");
  for (let i = 0; i < out.length; i++) out[i] = cells.charAt(i) === "#" ? 1 : 0;
  return out;
}

