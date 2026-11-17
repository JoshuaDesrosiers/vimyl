/**
 * Render assets: everything a backend needs to draw an artboard, in a form that loads with no
 * parsing. `buildAssetsData` (build-assets.ts) makes the data from a `.grd` file; the export
 * step stores it in the bundle; `RenderAssets` is the runtime view of it.
 */
import { LUT_WIDTH, type Backend } from "./backend";
import { parseColor, TRANSPARENT } from "./color";
import { IndexAtlas } from "./atlas";
import { BitmapFont, type FontData } from "./font";
import type { NineSliceRule } from "./nine-slice";

/** A sprite in the atlas. `frames` is `[x0, y0, x1, y1, ...]`, one pair per frame. */
export interface SpriteData {
  name: string;
  w: number;
  h: number;
  fps: number;
  /** LUT row of the sprite's palette. */
  slot: number;
  frames: number[];
}

/** A palette. `rgba[i]` is the color of palette index `i` (index 0 is transparent). */
export interface PaletteData {
  name: string;
  /** The palette chars, in declaration order. */
  chars: string;
  /** Palette index of each char of `chars` (transparent chars map to 0). */
  indices: number[];
  /** `LUT_WIDTH` packed colors. */
  rgba: Uint32Array;
}

/** A nine-slice rule and the sprite it applies to. */
export interface NineSliceData extends NineSliceRule {
  sprite: string;
}

/** Serializable render assets. */
export interface RenderAssetsData {
  atlas: { width: number; height: number; index: Uint8Array };
  /** Palettes in LUT-row order. The first one is the artboard palette. */
  palettes: PaletteData[];
  sprites: SpriteData[];
  nineSlices: NineSliceData[];
  /** The default text font (`mite`). */
  font: FontData;
  /** The fonts the file declares, by `font` declaration order. Absent in older bundles. */
  fonts?: FontData[];
  /** Packed background color per artboard name. Missing or `0` means transparent. */
  backgrounds: Record<string, number>;
  /** `slot << 8 | index` of the brightest color of the first palette: the default text color. */
  defaultColor: number;
  /** Packed color of the darkest opaque color of the first palette: what a vignette fades to. */
  darkest: number;
}

/** A sprite as the renderer sees it. */
export interface SpriteEntry {
  readonly id: number;
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly fps: number;
  readonly slot: number;
  /** Number of animation frames. */
  readonly frameCount: number;
  /** `[x, y]` atlas origin per frame, flattened. */
  readonly frames: readonly number[];
}

/** One palette preset: new `#rrggbb` colors for palette chars, by palette name. */
export type PalettePreset = Readonly<Record<string, Readonly<Record<string, string>>>>;

/**
 * The runtime view of render assets: atlas, palette LUT, sprite lookup and color resolution.
 *
 * @example
 * const assets = new RenderAssets(data);
 * assets.upload(backend);
 * assets.applyPreset(backend, { sweetie: { k: "#000000", w: "#ffffff" } });
 */
export class RenderAssets {
  readonly atlas: IndexAtlas;
  /** `slots * LUT_WIDTH` packed colors: the live palettes. */
  readonly lut: Uint32Array;
  /** The palettes as loaded, to restore after a preset. */
  #base: Uint32Array;
  readonly palettes: readonly PaletteData[];
  readonly sprites: readonly SpriteEntry[];
  readonly nineSlices = new Map<string, NineSliceRule>();
  readonly font: BitmapFont;
  /** Every font by name: the built-in `mite` (also {@link font}) and the ones the file declares. */
  readonly fonts = new Map<string, BitmapFont>();
  readonly backgrounds: Readonly<Record<string, number>>;

  #spriteByName = new Map<string, SpriteEntry>();
  #slotByName = new Map<string, number>();
  #charIndex = new Map<number, number>();
  #rows: Uint32Array[] = [];
  #texel = new Uint8Array(1);
  /** Packed `slot << 8 | index` of the brightest artboard-palette color. The default text color. */
  readonly defaultColor: number;
  /** Packed RGBA of the darkest non-transparent artboard-palette color. */
  readonly darkest: number;

  constructor(data: RenderAssetsData) {
    this.atlas = new IndexAtlas(data.atlas.width, data.atlas.height);
    this.atlas.data.set(data.atlas.index.subarray(0, this.atlas.data.length));
    this.palettes = data.palettes;
    this.backgrounds = data.backgrounds;
    for (const f of [data.font, ...(data.fonts ?? [])]) this.fonts.set(f.name, new BitmapFont(f));
    this.font = this.fonts.get(data.font.name)!;
    const slots = Math.max(1, data.palettes.length);
    this.lut = new Uint32Array(slots * LUT_WIDTH);
    for (let s = 0; s < data.palettes.length; s++) this.lut.set(data.palettes[s]!.rgba.subarray(0, LUT_WIDTH), s * LUT_WIDTH);
    this.#base = this.lut.slice();
    for (let s = 0; s < slots; s++) this.#rows.push(this.lut.subarray(s * LUT_WIDTH, (s + 1) * LUT_WIDTH));

    for (let s = 0; s < data.palettes.length; s++) {
      const p = data.palettes[s]!;
      this.#slotByName.set(p.name, s);
      for (let i = 0; i < p.chars.length; i++) {
        const code = p.chars.charCodeAt(i);
        if (!this.#charIndex.has(code)) this.#charIndex.set(code, (s << 8) | p.indices[i]!);
      }
    }

    const sprites: SpriteEntry[] = [];
    for (let i = 0; i < data.sprites.length; i++) {
      const s = data.sprites[i]!;
      const e: SpriteEntry = { ...s, id: i, frameCount: s.frames.length >> 1 };
      sprites.push(e);
      this.#spriteByName.set(s.name, e);
    }
    this.sprites = sprites;
    for (const { sprite, ...rule } of data.nineSlices) this.nineSlices.set(sprite, rule);

    this.defaultColor = data.defaultColor;
    this.darkest = data.darkest;
  }

  /** The bitmap font a text node names. `""`, `mite` and a name no font has give the built-in font. */
  fontOf(name: string): BitmapFont {
    return this.fonts.get(name) ?? this.font;
  }

  /** The sprite called `name`, or `undefined`. */
  sprite(name: string): SpriteEntry | undefined {
    return this.#spriteByName.get(name);
  }

  /** LUT row of the palette called `name`, or -1. */
  paletteSlot(name: string): number {
    return this.#slotByName.get(name) ?? -1;
  }

  /**
   * Resolves a palette char (as a char code) to `slot << 8 | index`, or -1 when no palette has it.
   * The first palette that defines the char wins, so the artboard palette takes precedence.
   */
  colorOf(code: number): number {
    return this.#charIndex.get(code) ?? -1;
  }

  /** A live view of one LUT row (`LUT_WIDTH` colors). */
  lutRow(slot: number): Uint32Array {
    return this.#rows[slot] ?? this.#rows[0]!;
  }

  /** Number of LUT rows. */
  get slotCount(): number {
    return this.#rows.length;
  }

  /** Background color of an artboard (`0` when it has none). */
  backgroundOf(artboard: string): number {
    return this.backgrounds[artboard] ?? TRANSPARENT;
  }

  /** Uploads the atlas and every palette row. Call once after creating the backend, and after a backend swap. */
  upload(backend: Backend): void {
    backend.uploadAtlas(this.atlas);
    for (let s = 0; s < this.#rows.length; s++) backend.setPalette(s, this.#rows[s]!);
  }

  /**
   * Changes palette colors in place and uploads only the changed LUT rows. `colors` maps palette
   * chars to `#rrggbb`. Chars the palette does not have, and `transparent` entries, are ignored.
   *
   * @example
   * assets.recolor(backend, "sweetie", { w: "#ffffff" });
   */
  recolor(backend: Backend, paletteName: string, colors: Readonly<Record<string, string>>): void {
    const slot = this.#slotByName.get(paletteName);
    if (slot === undefined) return;
    const p = this.palettes[slot]!;
    const row = this.#rows[slot]!;
    for (const ch of Object.keys(colors)) {
      const at = p.chars.indexOf(ch);
      const index = at < 0 ? 0 : p.indices[at]!;
      const color = parseColor(colors[ch]!);
      if (index === 0 || color === null || color === TRANSPARENT) continue;
      row[index] = color;
    }
    backend.setPalette(slot, row);
  }

  /** Applies a preset: one LUT row upload per palette it names. */
  applyPreset(backend: Backend, preset: PalettePreset): void {
    for (const name of Object.keys(preset)) this.recolor(backend, name, preset[name]!);
  }

  /** Restores the palettes as loaded. */
  resetPalettes(backend: Backend): void {
    this.lut.set(this.#base);
    for (let s = 0; s < this.#rows.length; s++) backend.setPalette(s, this.#rows[s]!);
  }

  /**
   * Paints one pixel of a sprite frame in palette `index`: one atlas texel, one `texSubImage2D`.
   * Returns false when the sprite, frame or coordinates do not exist.
   *
   * @example
   * assets.paint(backend, "ghost", 0, 3, 4, 7);
   */
  paint(backend: Backend, spriteName: string, frame: number, x: number, y: number, index: number): boolean {
    const s = this.#spriteByName.get(spriteName);
    if (s === undefined || frame < 0 || frame >= s.frameCount || x < 0 || y < 0 || x >= s.w || y >= s.h) return false;
    const ax = s.frames[frame * 2]! + x;
    const ay = s.frames[frame * 2 + 1]! + y;
    this.#texel[0] = index & 255;
    backend.patchAtlas(ax, ay, 1, 1, this.#texel);
    return true;
  }
}
