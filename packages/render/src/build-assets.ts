/**
 * Builds {@link RenderAssetsData} from a parsed `.grd` file: palettes, sprite frames packed into
 * the atlas, nine-slice rules, the bitmap font and artboard backgrounds.
 *
 * This is tooling (editor and export). A shipped game loads the finished data instead, so this
 * module is not part of the runtime's size budget.
 */
import { BUILTIN_FONT, diag, type Diagnostic, type FileNode, type FontNode, type PaletteNode, type SpriteNode } from "@griddle/lang";
import type { PaletteData, RenderAssetsData, SpriteData } from "./assets";
import type { FontData } from "./font";
import { nextPow2, ShelfAtlas, type Region } from "./atlas-packer";
import { LUT_WIDTH } from "./backend";
import { luma, parseColor, TRANSPARENT } from "./color";
import { MITE_ADVANCE, miteChars, MITE_H, MITE_W, miteGlyphPixels } from "./mite";

/** What {@link buildAssetsData} returns. */
export interface BuildResult {
  data: RenderAssetsData;
  /** Problems found while building. Sprites and palettes with errors are skipped or approximated. */
  diagnostics: Diagnostic[];
}

function buildPalette(node: PaletteNode, diagnostics: Diagnostic[]): PaletteData {
  const rgba = new Uint32Array(LUT_WIDTH);
  let chars = "";
  const indices: number[] = [];
  let next = 1;
  for (const e of node.entries) {
    let color = parseColor(e.color);
    if (color === null) {
      diagnostics.push(diag("error", "render/bad-color", `palette \`${node.name}\` char '${e.char}' has the invalid color \`${e.color}\``, e.span));
      color = TRANSPARENT;
    }
    chars += e.char;
    if (color === TRANSPARENT) {
      indices.push(0);
    } else if (next >= LUT_WIDTH) {
      diagnostics.push(diag("error", "render/palette-too-large", `palette \`${node.name}\` has more than 255 opaque colors`, e.span));
      indices.push(0);
    } else {
      rgba[next] = color;
      indices.push(next++);
    }
  }
  return { name: node.name, chars, indices, rgba };
}

/** A font strip waiting for its place in the atlas: `chars.length` glyphs of `w x h`, side by side. */
interface PendingFont {
  name: string;
  chars: string;
  w: number;
  h: number;
  advance: number;
  strip: Uint8Array;
}

/** The pixels of a declared font: glyph `i` is `chars[i]`; ink is index 1. Fonts the renderer cannot draw are skipped with a diagnostic. */
function buildFont(node: FontNode, palettes: readonly PaletteData[], paletteSlot: ReadonlyMap<string, number>, diagnostics: Diagnostic[]): PendingFont | null {
  if (node.name === BUILTIN_FONT || !(node.width >= 1) || !(node.height >= 1) || !Number.isInteger(node.width) || !Number.isInteger(node.height)) {
    diagnostics.push(diag("warning", "render/font-skipped", `font \`${node.name}\` is not drawable (its name or glyph size is invalid)`, node.span));
    return null;
  }
  const slot = node.palette === null ? -1 : (paletteSlot.get(node.palette) ?? -2);
  if (slot === -2) {
    diagnostics.push(diag("warning", "render/font-skipped", `font \`${node.name}\` uses the undeclared palette \`${node.palette}\``, node.span));
    return null;
  }
  const pal = slot >= 0 ? palettes[slot]! : null;
  const seen = new Set<string>();
  const glyphs = node.glyphs.filter((g) => {
    if (g.char.length !== 1 || seen.has(g.char)) return false;
    seen.add(g.char);
    return true;
  });
  if (glyphs.length === 0) {
    diagnostics.push(diag("warning", "render/font-skipped", `font \`${node.name}\` has no glyphs`, node.span));
    return null;
  }
  const { width: w, height: h } = node;
  const strip = new Uint8Array(w * glyphs.length * h);
  glyphs.forEach((g, i) => {
    for (let y = 0; y < h; y++) {
      const row = g.rows[y] ?? "";
      for (let x = 0; x < w; x++) {
        const c = row.charAt(x);
        let ink = c !== "" && c !== ".";
        if (pal !== null) {
          const at = pal.chars.indexOf(c);
          ink = at >= 0 && pal.indices[at] !== 0;
        }
        if (ink) strip[y * w * glyphs.length + i * w + x] = 1;
      }
    }
  });
  return { name: node.name, chars: glyphs.map((g) => g.char).join(""), w, h, advance: node.advance ?? w + 1, strip };
}

interface PendingSprite {
  node: SpriteNode;
  slot: number;
  frames: Uint8Array[];
}

/** What the renderer needs of a font whose strip sits at `at` in the atlas. */
function fontData(f: PendingFont, at: Region | undefined): FontData {
  return { name: f.name, chars: f.chars, glyphW: f.w, glyphH: f.h, advance: f.advance, x: at?.x ?? 0, y: at?.y ?? 0 };
}

/**
 * Collects every palette, sprite, nine-slice rule and artboard background of `file`.
 *
 * @example
 * const { data, diagnostics } = buildAssetsData(parse(source).file);
 * const assets = new RenderAssets(data);
 */
export function buildAssetsData(file: FileNode): BuildResult {
  const diagnostics: Diagnostic[] = [];
  const palettes: PaletteData[] = [];
  const paletteSlot = new Map<string, number>();
  for (const d of file.decls) {
    if (d.kind !== "palette" || paletteSlot.has(d.name)) continue;
    paletteSlot.set(d.name, palettes.length);
    palettes.push(buildPalette(d, diagnostics));
  }

  const pending: PendingSprite[] = [];
  for (const d of file.decls) {
    if (d.kind !== "sprite") continue;
    const slot = d.palette === null ? 0 : (paletteSlot.get(d.palette) ?? -1);
    if (slot < 0 || palettes.length === 0) {
      diagnostics.push(diag("error", "render/no-palette", `sprite \`${d.name}\` has no palette to draw with`, d.span));
      continue;
    }
    if (d.from !== null && d.frames.length === 0) {
      diagnostics.push(
        diag("warning", "render/sprite-external", `sprite \`${d.name}\` comes from \`${d.from}\`; import it before building assets`, d.span),
      );
      continue;
    }
    if (d.frames.length === 0 || d.width < 1 || d.height < 1) continue;
    const pal = palettes[slot]!;
    const lookup = new Map<string, number>();
    for (let i = 0; i < pal.chars.length; i++) lookup.set(pal.chars.charAt(i), pal.indices[i]!);
    const frames: Uint8Array[] = [];
    for (const f of d.frames) {
      const px = new Uint8Array(d.width * d.height);
      for (let y = 0; y < d.height; y++) {
        const row = f.rows[y] ?? "";
        for (let x = 0; x < d.width; x++) px[y * d.width + x] = lookup.get(row.charAt(x)) ?? 0;
      }
      frames.push(px);
    }
    pending.push({ node: d, slot, frames });
  }

  // Shelf packing works best tallest first.
  const CHARS = miteChars();
  const strip = new Uint8Array(MITE_W * CHARS.length * MITE_H);
  for (let g = 0; g < CHARS.length; g++) {
    const px = miteGlyphPixels(CHARS.charAt(g));
    for (let y = 0; y < MITE_H; y++) for (let x = 0; x < MITE_W; x++) strip[y * MITE_W * CHARS.length + g * MITE_W + x] = px[y * MITE_W + x]!;
  }
  // Font strips: `mite` first (item `si === -1`), then the declared fonts (`si === -2 - i`).
  const strips: PendingFont[] = [{ name: BUILTIN_FONT, chars: CHARS, w: MITE_W, h: MITE_H, advance: MITE_ADVANCE, strip }];
  const seenFonts = new Set<string>();
  for (const d of file.decls) {
    if (d.kind !== "font" || seenFonts.has(d.name)) continue;
    seenFonts.add(d.name);
    const f = buildFont(d, palettes, paletteSlot, diagnostics);
    if (f !== null) strips.push(f);
  }
  let maxW = 0;
  for (const p of pending) maxW = Math.max(maxW, p.node.width);
  for (const f of strips) maxW = Math.max(maxW, f.w * f.chars.length);
  const atlas = new ShelfAtlas(Math.max(256, nextPow2(maxW)), 32);
  const order = pending
    .flatMap((p, si) => p.frames.map((_, fi) => ({ si, fi, h: p.node.height })))
    .concat(strips.map((f, i) => ({ si: -1 - i, fi: 0, h: f.h })))
    .sort((a, b) => b.h - a.h || a.si - b.si || a.fi - b.fi);
  const placed: Region[][] = pending.map(() => []);
  const fontRegions: Region[] = [];
  for (const item of order) {
    if (item.si < 0) {
      const f = strips[-1 - item.si]!;
      fontRegions[-1 - item.si] = atlas.add(f.w * f.chars.length, f.h, f.strip)!;
      continue;
    }
    const p = pending[item.si]!;
    placed[item.si]![item.fi] = atlas.add(p.node.width, p.node.height, p.frames[item.fi]!)!;
  }
  const sprites: SpriteData[] = pending.map((p, i) => {
    const frames: number[] = [];
    for (const r of placed[i]!) frames.push(r.x, r.y);
    return { name: p.node.name, w: p.node.width, h: p.node.height, fps: p.node.fps ?? 0, slot: p.slot, frames };
  });

  const nineSlices = file.decls.flatMap((d) =>
    d.kind === "nineslice" ? [{ sprite: d.sprite, top: d.top, right: d.right, bottom: d.bottom, left: d.left, tile: d.fill === "tile" }] : [],
  );

  const backgrounds: Record<string, number> = {};
  for (const d of file.decls) {
    if (d.kind !== "artboard" || d.bg === null) continue;
    for (const p of palettes) {
      const at = p.chars.indexOf(d.bg);
      if (at >= 0) {
        backgrounds[d.name] = p.rgba[p.indices[at]!]!;
        break;
      }
    }
  }

  // Brightest and darkest opaque color of the first (artboard) palette.
  let defaultColor = 0;
  let darkest = 0xff000000;
  let bright = -1;
  let dark = Infinity;
  const first = palettes[0];
  for (let i = 1; first !== undefined && i < first.rgba.length; i++) {
    const c = first.rgba[i]!;
    if (c >>> 24 === 0) continue;
    const l = luma(c);
    if (l > bright) {
      bright = l;
      defaultColor = i;
    }
    if (l < dark) {
      dark = l;
      darkest = c;
    }
  }

  const data: RenderAssetsData = {
    atlas: { width: atlas.width, height: atlas.height, index: atlas.data },
    palettes,
    sprites,
    nineSlices,
    font: fontData(strips[0]!, fontRegions[0]),
    fonts: strips.slice(1).map((f, i) => fontData(f, fontRegions[i + 1])),
    backgrounds,
    defaultColor,
    darkest,
  };
  return { data, diagnostics };
}
