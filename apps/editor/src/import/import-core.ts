/**
 * The import pipeline, as a pure function over bytes: decode a PNG or an Aseprite file, decide how its colors become palette
 * characters, quantize, and describe the sprites, nine-slice rules and timelines to add. It touches no document and no DOM, so it runs in
 * `import.worker.ts` and is tested directly. `import-plan.ts` turns the outcome into document operations.
 */
import { diag, ZERO_SPAN, type Diagnostic } from "@griddle/lang";
import { isAseprite, layerFrame, parseAseprite, spriteLayers, type AseFile, type AseTag } from "./aseprite";
import { decodePng, isPng } from "./png";
import { matchPalette, paletteFromColors, quantizeImage, uniqueColors } from "./quantize";
import { MAX_NEW_COLORS, failed, type ImportKind, type ImportOutcome, type ImportRequest, type ImportedSlice, type ImportedSprite, type ImportedTag, type PaletteSpec } from "./types";

/** The kind of a file by its first bytes, or `null`. */
export function kindOf(bytes: Uint8Array): ImportKind | null {
  return isPng(bytes) ? "png" : isAseprite(bytes) ? "aseprite" : null;
}

/** A `.grd` identifier (snake_case) from a file or layer name: `Ghost Idle.png` becomes `ghost_idle`. */
export function snakeName(text: string, fallback = "sprite"): string {
  const base = text.replace(/\.[^./\\]*$/, "").replace(/^.*[/\\]/, "");
  const s = base
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return s === "" ? fallback : /^[a-z]/.test(s) ? s : `${fallback}_${s}`;
}

/** An image of a sprite before it has characters: its RGBA frames. */
interface RawSprite {
  name: string;
  w: number;
  h: number;
  fps: number | null;
  frames: Uint8Array[];
}

interface Decoded {
  sprites: RawSprite[];
  slices: ImportedSlice[];
  tags: ImportedTag[];
  diagnostics: Diagnostic[];
}

const warn = (message: string, hint?: string): Diagnostic => diag("warning", "import/warning", message, ZERO_SPAN, hint);

/** Copies a rectangle out of an RGBA image. */
function crop(rgba: Uint8Array, w: number, x: number, y: number, cw: number, ch: number): Uint8Array {
  const out = new Uint8Array(cw * ch * 4);
  for (let row = 0; row < ch; row++) out.set(rgba.subarray(((y + row) * w + x) * 4, ((y + row) * w + x + cw) * 4), row * cw * 4);
  return out;
}

/** True when some pixel is not transparent. */
function hasPixels(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! >= 128) return true;
  return false;
}

/** The sprite frames per second for frame durations in milliseconds (the mean), 1 to 60. */
export function fpsOf(durations: readonly number[]): number {
  const mean = durations.reduce((a, b) => a + b, 0) / Math.max(1, durations.length);
  return Math.min(60, Math.max(1, Math.round(1000 / Math.max(1, mean))));
}

/**
 * The order of source frames a tag plays, once through: forward, reverse, ping-pong (forward then back without repeating the ends) or
 * reverse ping-pong.
 *
 * @example
 * tagSequence({ name: "walk", from: 0, to: 3, direction: 2, repeat: 0 }); // [0, 1, 2, 3, 2, 1]
 */
export function tagSequence(tag: Pick<AseTag, "from" | "to" | "direction">): number[] {
  const up: number[] = [];
  for (let i = tag.from; i <= tag.to; i++) up.push(i);
  const down = up.slice().reverse();
  switch (tag.direction) {
    case 1:
      return down;
    case 2:
      return up.concat(up.length > 2 ? down.slice(1, -1) : []);
    case 3:
      return down.concat(down.length > 2 ? up.slice(1, -1) : []);
    default:
      return up;
  }
}

/**
 * A tag as a timeline of hold keys on the sprite's `frame`: every source frame lasts its duration, measured in timeline frames at `fps`.
 * Neighbours that show the same frame merge into one key.
 */
export function tagTimeline(tag: AseTag, sprite: string, name: string, durations: readonly number[], fps: number, frameCount: number): ImportedTag | null {
  const seq = tagSequence(tag).filter((i) => i >= 0 && i < frameCount);
  if (seq.length === 0) return null;
  const keys: { frame: number; value: number }[] = [];
  let at = 0;
  for (const i of seq) {
    if (keys.length === 0 || keys[keys.length - 1]!.value !== i) keys.push({ frame: at, value: i });
    at += Math.max(1, Math.round(((durations[i] ?? 100) * fps) / 1000));
  }
  return { name, sprite, frames: at, fps, loop: tag.repeat === 0, keys };
}

function decodeAseprite(bytes: Uint8Array, base: string): Decoded | { diagnostics: Diagnostic[] } {
  const r = parseAseprite(bytes);
  if (!r.ok) return { diagnostics: r.diagnostics };
  const file: AseFile = r.file;
  const diagnostics = [...r.diagnostics];
  const layers = spriteLayers(file);
  const hidden = file.layers.filter((l, i) => l.type === 0 && !layers.includes(i)).length;
  if (hidden > 0) diagnostics.push(warn(`${hidden} hidden ${hidden === 1 ? "layer was" : "layers were"} not imported`, "show a layer in Aseprite to import it"));
  if (file.layers.some((l) => l.type === 2)) diagnostics.push(warn("tilemap layers are not imported", "flatten them to image layers in Aseprite"));
  const sprites: RawSprite[] = [];
  const frameCount = file.durations.length;
  const fps = frameCount > 1 ? fpsOf(file.durations) : null;
  const used = new Set<string>();
  const live = layers.filter((i) => {
    for (let f = 0; f < frameCount; f++) if (hasPixels(layerFrame(file, i, f))) return true;
    diagnostics.push(warn(`layer "${file.layers[i]!.name}" has no pixels and was not imported`));
    return false;
  });
  for (const i of live) {
    const l = file.layers[i]!;
    let name = live.length === 1 ? base : `${base}_${snakeName(l.name, "layer")}`;
    for (let n = 2; used.has(name); n++) name = `${name.replace(/_\d+$/, "")}_${n}`;
    used.add(name);
    sprites.push({ name, w: file.w, h: file.h, fps, frames: Array.from({ length: frameCount }, (_, f) => layerFrame(file, i, f)) });
  }
  if (sprites.length === 0) return { diagnostics: [diag("error", "import/empty", "the file has no visible pixels to import", ZERO_SPAN, "show at least one layer that has something drawn on it")] };

  // Slices with a nine-patch center are nine-slice rules. A slice that is smaller than the canvas also crops its sprite.
  const slices: ImportedSlice[] = [];
  for (const s of file.slices) {
    if (s.center === null) {
      diagnostics.push(warn(`slice "${s.name}" has no 9-slice center, so it is not imported`, "turn on 9-slices for the slice in Aseprite"));
      continue;
    }
    const want = snakeName(s.name, "slice");
    const target = sprites.find((p) => p.name === want || p.name.endsWith(`_${want}`)) ?? sprites[0]!;
    const inside = s.x >= 0 && s.y >= 0 && s.w > 0 && s.h > 0 && s.x + s.w <= file.w && s.y + s.h <= file.h;
    if (!inside) {
      diagnostics.push(warn(`slice "${s.name}" reaches outside the canvas and was skipped`));
      continue;
    }
    const left = s.center.x;
    const top = s.center.y;
    const right = s.w - (s.center.x + s.center.w);
    const bottom = s.h - (s.center.y + s.center.h);
    if (left < 0 || top < 0 || right < 0 || bottom < 0 || left + right >= s.w || top + bottom >= s.h) {
      diagnostics.push(warn(`the 9-slice center of "${s.name}" does not leave a middle, so it was skipped`));
      continue;
    }
    if (s.x !== 0 || s.y !== 0 || s.w !== file.w || s.h !== file.h) {
      target.frames = target.frames.map((px) => crop(px, target.w, s.x, s.y, s.w, s.h));
      target.w = s.w;
      target.h = s.h;
    }
    slices.push({ sprite: target.name, top, right, bottom, left });
  }

  // Tags become timelines, one per sprite that animates (names are made unique when several sprites share a tag).
  const tags: ImportedTag[] = [];
  const timelineNames = new Set<string>();
  for (const t of file.tags) {
    for (const sp of sprites) {
      if (sp.frames.length < 2) continue;
      const tn = snakeName(t.name, "tag");
      let name = sprites.length === 1 ? tn : `${sp.name}_${tn}`;
      for (let n = 2; timelineNames.has(name); n++) name = `${name.replace(/_\d+$/, "")}_${n}`;
      const tl = tagTimeline(t, sp.name, name, file.durations, sp.fps ?? 12, sp.frames.length);
      if (tl === null) {
        diagnostics.push(warn(`tag "${t.name}" names frames the file does not have, so it was skipped`));
        continue;
      }
      timelineNames.add(name);
      tags.push(tl);
    }
  }
  return { sprites, slices, tags, diagnostics };
}

/**
 * Imports a file. Never throws: a file that cannot be read gives `ok: false` and the reasons.
 *
 * @example
 * const out = importFile({ name: "ghost.png", bytes, options: { palette: "auto" }, active: palette });
 * if (out.ok) console.log(out.sprites.map((s) => s.name));
 */
export function importFile(req: ImportRequest): ImportOutcome {
  const base = snakeName(req.name);
  const kind = kindOf(req.bytes);
  let decoded: Decoded;
  if (kind === "png") {
    const r = decodePng(req.bytes);
    if (!r.ok) return failed(r.diagnostics);
    decoded = { sprites: [{ name: base, w: r.image.w, h: r.image.h, fps: null, frames: [r.image.rgba] }], slices: [], tags: [], diagnostics: [] };
  } else if (kind === "aseprite") {
    const d = decodeAseprite(req.bytes, base);
    if (!("sprites" in d)) return failed(d.diagnostics);
    decoded = d;
  } else {
    return failed([diag("error", "import/kind", `${req.name} is not a PNG or Aseprite file`, ZERO_SPAN, "import .png, .ase or .aseprite files")]);
  }

  const diagnostics = [...decoded.diagnostics];
  const images = decoded.sprites.flatMap((s) => s.frames);
  const { colors, hasAlpha } = uniqueColors(images);
  if (colors.length === 0) return failed([...diagnostics, diag("error", "import/empty", "the image has no opaque pixels", ZERO_SPAN)]);

  // Which palette do the sprites use?
  const active = req.active !== null && req.active.entries.some((e) => e.color !== "transparent") ? req.active : null;
  const activeMatch = active === null ? null : matchPalette(active);
  const activeColors = new Set(activeMatch?.colors ?? []);
  const inActive = colors.every((c) => activeColors.has(c));
  let mode: "active" | "new";
  switch (req.options.palette) {
    case "active":
      mode = active === null ? "new" : "active";
      break;
    case "new":
      mode = colors.length <= MAX_NEW_COLORS ? "new" : active === null ? "new" : "active";
      break;
    default:
      mode = active !== null && inActive && (!hasAlpha || activeMatch!.transparent !== null) ? "active" : colors.length <= MAX_NEW_COLORS ? "new" : "active";
  }
  if (req.options.palette === "new" && mode === "active") diagnostics.push(warn(`the image has ${colors.length} colors, more than the ${MAX_NEW_COLORS} a new palette gets, so it uses the active palette`));
  if (active === null && req.options.palette === "active") diagnostics.push(warn("the project has no palette yet, so a new one was made from the image"));
  if (mode === "new" && colors.length > 255) return failed([...diagnostics, diag("error", "import/colors", `the image has ${colors.length} colors, more than a palette can hold`, ZERO_SPAN, "reduce the colors in your image editor first")]);

  let spec: PaletteSpec;
  let newPalette: PaletteSpec | null = null;
  if (mode === "new") {
    spec = paletteFromColors(`${base}_palette`, colors, hasAlpha);
    newPalette = spec;
  } else {
    spec = active!;
    if (hasAlpha && activeMatch!.transparent === null) diagnostics.push(warn(`the palette ${spec.name} has no transparent color, so transparent pixels became ${activeMatch!.chars[0] ?? "a color"}`, "add a transparent entry such as `. transparent` to the palette"));
  }
  const match = matchPalette(spec);

  let quantized = 0;
  const sprites: ImportedSprite[] = decoded.sprites.map((s) => {
    const frames: string[][] = s.frames.map((px) => {
      const q = quantizeImage(px, s.w, s.h, match);
      quantized += q.changed;
      return q.rows;
    });
    return { name: s.name, width: s.w, height: s.h, fps: s.fps, frames };
  });
  if (quantized > 0) diagnostics.push(warn(`${quantized} ${quantized === 1 ? "pixel was" : "pixels were"} not in the palette and took the nearest color`));
  return { ok: true, newPalette, palette: spec.name, sprites, slices: decoded.slices, tags: decoded.tags, diagnostics, summary: { mode, colors: colors.length, quantized } };
}
