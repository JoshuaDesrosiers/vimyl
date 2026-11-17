/**
 * The generated high-contrast palette preset.
 *
 * The goal is the largest possible lightness gap between every pair of colors a palette uses, without changing which
 * color is lighter than which, and without changing hues. So the colors keep their order by lightness and their hue
 * and saturation, and their CIE lightness (L*) is spread evenly over 0..100: with `n` colors the gap between neighbors is
 * `100 / (n - 1)`, which is the best any set of `n` colors can have. A color that cannot hold its saturation at its new
 * lightness (a pure blue cannot be very light and still be pure) loses the saturation it must, never its hue.
 */
import { alpha, packRGBA, type PalettePreset, type RenderAssets } from "@griddle/render";
import { lightness, luminanceOfLightness, relativeLuminance } from "./contrast";

/** Hue (degrees), saturation and lightness of HSL, from 0..1 channels. */
function toHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return [h < 0 ? h + 360 : h, s, l];
}

/** Packed opaque color from HSL. */
function fromHsl(h: number, s: number, l: number): number {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return packRGBA(Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255), 255);
}

/** The color with the hue and saturation of `color` whose CIE lightness is `target` (0..100). */
function withLightness(color: number, target: number): number {
  const [h, s] = toHsl((color & 255) / 255, ((color >>> 8) & 255) / 255, ((color >>> 16) & 255) / 255);
  const y = luminanceOfLightness(target);
  // Luminance rises with HSL lightness for a fixed hue and saturation, so bisect.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (relativeLuminance(fromHsl(h, s, mid)) < y) lo = mid;
    else hi = mid;
  }
  // Pick the better of the two ends of the interval after rounding to bytes.
  const a = fromHsl(h, s, lo);
  const b = fromHsl(h, s, hi);
  return Math.abs(lightness(a) - target) <= Math.abs(lightness(b) - target) ? a : b;
}

/**
 * Spreads the lightness of `colors` evenly over 0..100, keeping their order by lightness (ties keep list order), hue and
 * saturation. Returns the new packed opaque colors in the same order as the input. Fewer than two colors come back unchanged.
 *
 * @example
 * spreadLightness([0xff333333, 0xff444444, 0xff555555]); // near black, mid gray, near white
 */
export function spreadLightness(colors: readonly number[]): number[] {
  const n = colors.length;
  if (n < 2) return colors.map((c) => (c | 0xff000000) >>> 0);
  const order = colors.map((c, i) => ({ i, l: lightness(c) })).sort((a, b) => a.l - b.l || a.i - b.i);
  const out = new Array<number>(n);
  for (let k = 0; k < n; k++) {
    const e = order[k]!;
    out[e.i] = withLightness(colors[e.i]!, (100 * k) / (n - 1));
  }
  return out;
}

/**
 * The smallest CIE lightness difference between any two of `colors` (100 for fewer than two). The number
 * {@link spreadLightness} maximizes.
 *
 * @example
 * minLightnessGap([0xff000000, 0xffffffff]); // 100
 */
export function minLightnessGap(colors: readonly number[]): number {
  const l = colors.map(lightness).sort((a, b) => a - b);
  let gap = 100;
  for (let i = 1; i < l.length; i++) gap = Math.min(gap, l[i]! - l[i - 1]!);
  return gap;
}

/** `#rrggbb` of a packed color. */
export function hex(c: number): string {
  const h = (v: number): string => v.toString(16).padStart(2, "0");
  return `#${h(c & 255)}${h((c >>> 8) & 255)}${h((c >>> 16) & 255)}`;
}

/**
 * A palette preset that makes every palette of the assets high contrast: the colors each palette uses (its non-transparent
 * entries, as they are in the live LUT now) get an even spread of lightness. Apply it with `assets.applyPreset(backend, preset)`.
 *
 * @example
 * assets.applyPreset(backend, highContrastPreset(assets));
 */
export function highContrastPreset(assets: RenderAssets): PalettePreset {
  const preset: Record<string, Record<string, string>> = {};
  for (let slot = 0; slot < assets.palettes.length; slot++) {
    const p = assets.palettes[slot]!;
    const row = assets.lutRow(slot);
    const indices: number[] = [];
    for (let i = 0; i < p.chars.length; i++) {
      const index = p.indices[i]!;
      if (index !== 0 && alpha(row[index]!) >= 128 && indices.indexOf(index) < 0) indices.push(index);
    }
    const spread = spreadLightness(indices.map((i) => row[i]!));
    const byIndex = new Map<number, number>();
    indices.forEach((index, k) => byIndex.set(index, spread[k]!));
    const colors: Record<string, string> = {};
    for (let i = 0; i < p.chars.length; i++) {
      const c = byIndex.get(p.indices[i]!);
      if (c !== undefined) colors[p.chars[i]!] = hex(c);
    }
    preset[p.name] = colors;
  }
  return preset;
}