/**
 * Color math for contrast: sRGB to linear light, WCAG relative luminance and contrast ratio, and CIE lightness (L*).
 *
 * Colors are packed RGBA as `@griddle/render` uses them (`r | g << 8 | b << 16 | a << 24`).
 */

/** sRGB byte to linear light (0..1), by table. */
const LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * WCAG relative luminance, 0 (black) to 1 (white).
 *
 * @example
 * relativeLuminance(0xffffffff); // 1
 */
export function relativeLuminance(c: number): number {
  return 0.2126 * LINEAR[c & 255]! + 0.7152 * LINEAR[(c >>> 8) & 255]! + 0.0722 * LINEAR[(c >>> 16) & 255]!;
}

/**
 * WCAG contrast ratio of two colors, 1 to 21.
 *
 * @example
 * contrastRatio(0xff000000, 0xffffffff); // 21
 */
export function contrastRatio(a: number, b: number): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return la > lb ? (la + 0.05) / (lb + 0.05) : (lb + 0.05) / (la + 0.05);
}

/** CIE lightness of a relative luminance `y` (0..1), 0 to 100. Perceptually even, so equal steps look equal. */
export function lightnessOfLuminance(y: number): number {
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}

/** Relative luminance of a CIE lightness `l` (0..100). The inverse of {@link lightnessOfLuminance}. */
export function luminanceOfLightness(l: number): number {
  const f = (l + 16) / 116;
  return l > 8 ? f * f * f : l / (24389 / 27);
}

/**
 * CIE lightness (L*) of a packed color, 0 to 100.
 *
 * @example
 * lightness(0xffffffff); // 100
 */
export function lightness(c: number): number {
  return lightnessOfLuminance(relativeLuminance(c));
}
