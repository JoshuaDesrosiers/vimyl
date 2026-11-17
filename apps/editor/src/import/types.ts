/**
 * The data that crosses the import worker's boundary. Everything here is plain (numbers, strings, arrays), so it is structured-cloned
 * by `postMessage` and checked in tests without a worker.
 */
import type { Diagnostic } from "@griddle/lang";

/** A palette as plain data: characters and `#rrggbb` colors (or `transparent`). */
export interface PaletteSpec {
  name: string;
  entries: { char: string; color: string }[];
}

/** How the colors of an image become palette characters. */
export interface ImportOptions {
  /**
   * `active` maps every color to the nearest color of the active palette. `new` makes a palette from the image's own colors (at most
   * {@link MAX_NEW_COLORS}). `auto` keeps the active palette when the image already uses only its colors, makes a new palette
   * when the image has few colors, and maps to the active palette otherwise.
   */
  palette: "auto" | "active" | "new";
}

/** The most colors a palette made from an image gets. */
export const MAX_NEW_COLORS = 64;

/** A request to the import worker. */
export interface ImportRequest {
  /** The file name, for naming sprites and the palette (`ghost.png`). */
  name: string;
  bytes: Uint8Array;
  options: ImportOptions;
  /** The active palette of the project, or `null` when it has none. */
  active: PaletteSpec | null;
}

/** An imported sprite: rows of palette characters. */
export interface ImportedSprite {
  name: string;
  width: number;
  height: number;
  /** Frames per second, for sprites with more than one frame. */
  fps: number | null;
  /** One list of rows per frame. */
  frames: string[][];
}

/** A nine-slice rule from an Aseprite slice. */
export interface ImportedSlice {
  sprite: string;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** An Aseprite tag as a timeline: hold keys of the sprite's `frame`. */
export interface ImportedTag {
  /** Timeline name (snake_case). */
  name: string;
  /** The sprite the timeline animates. */
  sprite: string;
  /** Length in timeline frames, and its rate. */
  frames: number;
  fps: number;
  loop: boolean;
  /** `frame` is the timeline frame, `value` the sprite frame shown from then on. */
  keys: { frame: number; value: number }[];
}

/** What the worker returns. */
export interface ImportOutcome {
  ok: boolean;
  /** A palette made for this import, or `null` when the sprites use an existing one. */
  newPalette: PaletteSpec | null;
  /** The palette the sprites are drawn with. */
  palette: string;
  sprites: ImportedSprite[];
  slices: ImportedSlice[];
  tags: ImportedTag[];
  diagnostics: Diagnostic[];
  /** What was done, for the announcement. */
  summary: { mode: "active" | "new"; colors: number; quantized: number };
}

/** The file kinds the importer knows. */
export type ImportKind = "png" | "aseprite";

/** An import that did nothing, with the reasons. */
export function failed(diagnostics: Diagnostic[]): ImportOutcome {
  return { ok: false, newPalette: null, palette: "", sprites: [], slices: [], tags: [], diagnostics, summary: { mode: "active", colors: 0, quantized: 0 } };
}
