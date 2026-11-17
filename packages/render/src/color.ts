/**
 * Packed colors.
 *
 * A color is one `uint32` in the byte order of an `ImageData` pixel on a little-endian host:
 * `r | g << 8 | b << 16 | a << 24`. Every browser Griddle targets is little-endian, and
 * `Uint32Array` views of `ImageData` and of WebGL `RGBA8` readbacks agree with it.
 *
 * Pixel art has no half-transparent pixels, so a palette color is either fully transparent
 * (`0`, all bytes zero) or fully opaque (alpha 255). Both backends rely on that to blend
 * without arithmetic and stay pixel-identical.
 */

/** The fully transparent color. Palette index 0 is always this. */
export const TRANSPARENT = 0;

/**
 * Packs four 0..255 channels.
 *
 * @example
 * packRGBA(255, 0, 0, 255) === 0xff0000ff;
 */
export function packRGBA(r: number, g: number, b: number, a: number): number {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** Red channel of a packed color. */
export function red(c: number): number {
  return c & 255;
}
/** Green channel of a packed color. */
export function green(c: number): number {
  return (c >>> 8) & 255;
}
/** Blue channel of a packed color. */
export function blue(c: number): number {
  return (c >>> 16) & 255;
}
/** Alpha channel of a packed color. */
export function alpha(c: number): number {
  return c >>> 24;
}

/**
 * Parses a `.grd` palette color: `transparent`, `#rrggbb` or `#rrggbbaa`. An alpha below 128
 * means transparent, anything else opaque (pixel art is binary-alpha). Returns `null` for text
 * that is not a color.
 *
 * @example
 * parseColor("#1a1c2c"); // 0xff2c1c1a
 * parseColor("transparent"); // 0
 */
export function parseColor(text: string): number | null {
  if (text === "transparent") return TRANSPARENT;
  if (text.charCodeAt(0) !== 35 || (text.length !== 7 && text.length !== 9)) return null;
  for (let i = 1; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const hex = (c >= 48 && c <= 57) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70);
    if (!hex) return null;
  }
  const r = parseInt(text.slice(1, 3), 16);
  const g = parseInt(text.slice(3, 5), 16);
  const b = parseInt(text.slice(5, 7), 16);
  const a = text.length === 9 ? parseInt(text.slice(7, 9), 16) : 255;
  return a < 128 ? TRANSPARENT : packRGBA(r, g, b, 255);
}

/**
 * Forces a color to the binary-alpha rule: alpha below 128 becomes {@link TRANSPARENT}, anything
 * else becomes opaque.
 *
 * @example
 * normalizeColor(0x80ff0000) === 0xff0000ff;
 */
export function normalizeColor(c: number): number {
  return alpha(c) < 128 ? TRANSPARENT : (c | 0xff000000) >>> 0;
}

/**
 * Perceived brightness on a 0..255 scale (integer Rec. 601 weights). Used to pick the darkest and
 * brightest palette entry.
 *
 * @example
 * luma(0xffffffff); // 255
 */
export function luma(c: number): number {
  return (red(c) * 299 + green(c) * 587 + blue(c) * 114) / 1000;
}
