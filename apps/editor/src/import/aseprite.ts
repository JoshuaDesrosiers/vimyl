/**
 * An Aseprite (`.ase`, `.aseprite`) reader: header, frames, layers, cels (raw, linked, zlib-compressed), tags, slices and the palette.
 * It follows the public file format specification. Everything it cannot use (tilemaps, groups) is skipped with a warning.
 *
 * The reader returns RGBA canvases per layer and frame; turning them into palette characters is `import-core.ts`.
 * Problems are diagnostics, never exceptions: a truncated file reports where it ended.
 */
import { unzlibSync } from "fflate";
import { diag, ZERO_SPAN, type Diagnostic } from "@griddle/lang";

/** One layer. */
export interface AseLayer {
  name: string;
  /** Shown in Aseprite, and so are all its parent groups. */
  visible: boolean;
  /** 0 normal image layer, 1 group, 2 tilemap. */
  type: number;
  /** 0..255. */
  opacity: number;
  /** Nesting level: groups hold the layers that follow with a higher level. */
  level: number;
}

/** One cel: a layer's image in one frame, at an offset. */
export interface AseCel {
  layer: number;
  frame: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0..255. */
  opacity: number;
  /** RGBA, `w * h * 4` bytes. */
  rgba: Uint8Array;
}

/** An animation tag: a named range of frames. */
export interface AseTag {
  name: string;
  from: number;
  to: number;
  /** 0 forward, 1 reverse, 2 ping-pong, 3 ping-pong reverse. */
  direction: number;
  /** How many times to play: 0 is forever. */
  repeat: number;
}

/** A slice: a named rectangle, possibly with a nine-patch center. */
export interface AseSlice {
  name: string;
  /** The bounds in the first key. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The nine-patch center, relative to the bounds, or `null`. */
  center: { x: number; y: number; w: number; h: number } | null;
}

/** A parsed Aseprite file. */
export interface AseFile {
  w: number;
  h: number;
  /** Frame durations in milliseconds. */
  durations: number[];
  layers: AseLayer[];
  /** Cels by `layer`, then `frame`. A frame without a cel in a layer has none. */
  cels: Map<number, Map<number, AseCel>>;
  tags: AseTag[];
  slices: AseSlice[];
}

/** The result of reading. */
export type AseResult = { ok: true; file: AseFile; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[] };

const MAGIC_FILE = 0xa5e0;
const MAGIC_FRAME = 0xf1fa;

/** True when the bytes look like an Aseprite file. */
export function isAseprite(bytes: Uint8Array): boolean {
  return bytes.length >= 128 && (bytes[4]! | (bytes[5]! << 8)) === MAGIC_FILE;
}

/** A little-endian cursor that throws a `RangeError` past the end (caught once, at the top of `parseAseprite`). */
class Reader {
  readonly v: DataView;
  constructor(
    readonly bytes: Uint8Array,
    public pos = 0,
  ) {
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u8(): number {
    return this.v.getUint8(this.pos++);
  }
  u16(): number {
    const x = this.v.getUint16(this.pos, true);
    this.pos += 2;
    return x;
  }
  i16(): number {
    const x = this.v.getInt16(this.pos, true);
    this.pos += 2;
    return x;
  }
  u32(): number {
    const x = this.v.getUint32(this.pos, true);
    this.pos += 4;
    return x;
  }
  i32(): number {
    const x = this.v.getInt32(this.pos, true);
    this.pos += 4;
    return x;
  }
  skip(n: number): void {
    if (this.pos + n > this.bytes.length) throw new RangeError("past the end");
    this.pos += n;
  }
  str(): string {
    const n = this.u16();
    if (this.pos + n > this.bytes.length) throw new RangeError("past the end");
    const s = new TextDecoder().decode(this.bytes.subarray(this.pos, this.pos + n));
    this.pos += n;
    return s;
  }
  take(n: number): Uint8Array {
    if (n < 0 || this.pos + n > this.bytes.length) throw new RangeError("past the end");
    const out = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
}

function warn(message: string, hint?: string): Diagnostic {
  return diag("warning", "import/aseprite", message, ZERO_SPAN, hint);
}

/** Converts a cel's pixels (RGBA, grayscale+alpha or indexed) to RGBA. */
function toRgba(depth: number, raw: Uint8Array, w: number, h: number, palette: Uint8Array, transparentIndex: number): Uint8Array | null {
  const n = w * h;
  const out = new Uint8Array(n * 4);
  if (depth === 32) {
    if (raw.length < n * 4) return null;
    out.set(raw.subarray(0, n * 4));
  } else if (depth === 16) {
    if (raw.length < n * 2) return null;
    for (let i = 0; i < n; i++) {
      const g = raw[i * 2]!;
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = g;
      out[i * 4 + 3] = raw[i * 2 + 1]!;
    }
  } else if (depth === 8) {
    if (raw.length < n) return null;
    for (let i = 0; i < n; i++) {
      const p = raw[i]!;
      if (p === transparentIndex || p * 4 + 3 >= palette.length) continue;
      out[i * 4] = palette[p * 4]!;
      out[i * 4 + 1] = palette[p * 4 + 1]!;
      out[i * 4 + 2] = palette[p * 4 + 2]!;
      out[i * 4 + 3] = palette[p * 4 + 3]!;
    }
  } else return null;
  return out;
}

/**
 * Reads an Aseprite file.
 *
 * @example
 * const r = parseAseprite(bytes);
 * if (r.ok) r.file.layers.map((l) => l.name);
 */
export function parseAseprite(bytes: Uint8Array): AseResult {
  if (!isAseprite(bytes)) return { ok: false, diagnostics: [diag("error", "import/aseprite", "this is not an Aseprite file", ZERO_SPAN, "Aseprite files start with a 128 byte header")] };
  const diagnostics: Diagnostic[] = [];
  const r = new Reader(bytes);
  try {
    r.skip(6);
    const frameCount = r.u16();
    const w = r.u16();
    const h = r.u16();
    const depth = r.u16();
    r.skip(4); // flags
    const defaultSpeed = r.u16();
    r.skip(8);
    const transparentIndex = r.u8();
    r.skip(3);
    r.skip(2); // number of colors
    r.skip(2); // pixel ratio
    r.skip(8); // grid
    r.skip(84);
    if (w < 1 || h < 1 || frameCount < 1) return { ok: false, diagnostics: [diag("error", "import/aseprite", `the file is ${w}x${h} with ${frameCount} frames, which cannot be imported`, ZERO_SPAN)] };
    if (![8, 16, 32].includes(depth)) return { ok: false, diagnostics: [diag("error", "import/aseprite", `unsupported color depth ${depth}`, ZERO_SPAN, "export the sprite as RGBA, grayscale or indexed")] };

    const layers: AseLayer[] = [];
    const cels = new Map<number, Map<number, AseCel>>();
    const durations: number[] = [];
    const tags: AseTag[] = [];
    const slices: AseSlice[] = [];
    let palette = new Uint8Array(256 * 4);
    const skipped = new Set<string>();

    for (let f = 0; f < frameCount; f++) {
      const frameStart = r.pos;
      const frameBytes = r.u32();
      if (r.u16() !== MAGIC_FRAME) return { ok: false, diagnostics: [diag("error", "import/aseprite", `frame ${f + 1} has no frame marker: the file is damaged`, ZERO_SPAN)] };
      const oldCount = r.u16();
      durations.push(r.u16() || defaultSpeed);
      r.skip(2);
      const newCount = r.u32();
      const chunks = newCount === 0 ? oldCount : newCount;
      for (let c = 0; c < chunks; c++) {
        const start = r.pos;
        const size = r.u32();
        const type = r.u16();
        const end = start + size;
        if (size < 6 || end > bytes.length) throw new RangeError("a chunk reaches past the end of the file");
        switch (type) {
          case 0x2004: {
            // layer
            const flags = r.u16();
            const kind = r.u16();
            const level = r.u16();
            r.skip(4);
            r.skip(2); // blend mode
            const opacity = r.u8();
            r.skip(3);
            const name = r.str();
            layers.push({ name, visible: (flags & 1) !== 0, type: kind, opacity, level });
            break;
          }
          case 0x2005: {
            // cel
            const layer = r.u16();
            const x = r.i16();
            const y = r.i16();
            const opacity = r.u8();
            const kind = r.u16();
            r.skip(2); // z-index
            r.skip(5);
            const L = layers[layer];
            if (L === undefined) {
              diagnostics.push(warn(`a cel in frame ${f + 1} names layer ${layer}, which does not exist`));
              break;
            }
            let cel: AseCel | null = null;
            if (kind === 0 || kind === 2) {
              const cw = r.u16();
              const ch = r.u16();
              const data = r.take(end - r.pos);
              let raw = data;
              if (kind === 2) {
                try {
                  raw = unzlibSync(data);
                } catch {
                  diagnostics.push(warn(`the image of layer "${L.name}" in frame ${f + 1} is damaged and was skipped`));
                  break;
                }
              }
              const rgba = toRgba(depth, raw, cw, ch, palette, transparentIndex);
              if (rgba === null) diagnostics.push(warn(`the image of layer "${L.name}" in frame ${f + 1} is shorter than its size and was skipped`));
              else cel = { layer, frame: f, x, y, w: cw, h: ch, opacity, rgba };
            } else if (kind === 1) {
              const from = r.u16();
              const src = cels.get(layer)?.get(from);
              if (src !== undefined) cel = { ...src, frame: f, opacity };
            } else if (!skipped.has("tilemap")) {
              skipped.add("tilemap");
              diagnostics.push(warn("tilemap cels are not imported", "flatten the tilemap layer to an image layer in Aseprite"));
            }
            if (cel !== null) {
              let byFrame = cels.get(layer);
              if (byFrame === undefined) cels.set(layer, (byFrame = new Map()));
              byFrame.set(f, cel);
            }
            break;
          }
          case 0x2018: {
            // tags
            const n = r.u16();
            r.skip(8);
            for (let i = 0; i < n; i++) {
              const from = r.u16();
              const to = r.u16();
              const direction = r.u8();
              const repeat = r.u16();
              r.skip(6);
              r.skip(3);
              r.skip(1);
              tags.push({ name: r.str(), from, to, direction, repeat });
            }
            break;
          }
          case 0x2019: {
            // palette
            const total = r.u32();
            const first = r.u32();
            const last = r.u32();
            r.skip(8);
            if (total > palette.length / 4) {
              const bigger = new Uint8Array(total * 4);
              bigger.set(palette);
              palette = bigger;
            }
            for (let i = first; i <= last; i++) {
              const flags = r.u16();
              palette[i * 4] = r.u8();
              palette[i * 4 + 1] = r.u8();
              palette[i * 4 + 2] = r.u8();
              palette[i * 4 + 3] = r.u8();
              if ((flags & 1) !== 0) r.str();
            }
            break;
          }
          case 0x0004:
          case 0x0011: {
            // old palette chunks: packets of (skip, count, rgb...)
            const packets = r.u16();
            let at = 0;
            for (let p = 0; p < packets; p++) {
              at += r.u8();
              const count = r.u8() || 256;
              for (let i = 0; i < count; i++) {
                const scale = type === 0x0011 ? 4 : 1;
                palette[at * 4] = Math.min(255, r.u8() * scale);
                palette[at * 4 + 1] = Math.min(255, r.u8() * scale);
                palette[at * 4 + 2] = Math.min(255, r.u8() * scale);
                palette[at * 4 + 3] = 255;
                at++;
              }
            }
            break;
          }
          case 0x2022: {
            // slice
            const keys = r.u32();
            const flags = r.u32();
            r.skip(4);
            const name = r.str();
            let first: AseSlice | null = null;
            for (let k = 0; k < keys; k++) {
              r.u32(); // frame
              const x = r.i32();
              const y = r.i32();
              const sw = r.u32();
              const sh = r.u32();
              let center: AseSlice["center"] = null;
              if ((flags & 1) !== 0) center = { x: r.i32(), y: r.i32(), w: r.u32(), h: r.u32() };
              if ((flags & 2) !== 0) r.skip(8);
              first ??= { name, x, y, w: sw, h: sh, center };
            }
            if (first !== null) slices.push(first);
            break;
          }
          default:
            break;
        }
        r.pos = end;
      }
      r.pos = frameStart + frameBytes;
    }
    return { ok: true, file: { w, h, durations, layers, cels, tags, slices }, diagnostics };
  } catch (e) {
    const why = e instanceof RangeError ? "the file ends too early" : "the file is damaged";
    return { ok: false, diagnostics: [diag("error", "import/aseprite", `${why} (at byte ${r.pos} of ${bytes.length})`, ZERO_SPAN, "export it again from Aseprite")] };
  }
}

/**
 * The layers that become sprites: image layers that are visible with every group around them visible. Groups and tilemaps are not
 * sprites. Returns their indices in file order.
 */
export function spriteLayers(file: AseFile): number[] {
  const out: number[] = [];
  // `hidden[level]` is true while a group at that level is hidden: its children (higher level) are hidden too.
  const groupHidden: boolean[] = [];
  file.layers.forEach((l, i) => {
    groupHidden.length = l.level;
    const parentHidden = groupHidden.some((x) => x);
    if (l.type === 1) {
      groupHidden[l.level] = !l.visible;
      return;
    }
    if (l.type === 0 && l.visible && !parentHidden) out.push(i);
  });
  return out;
}

/**
 * One layer's frame as an RGBA canvas the size of the sprite: the cel placed at its offset, its opacity (cel times layer) applied to the alpha.
 * A frame with no cel is transparent.
 */
export function layerFrame(file: AseFile, layer: number, frame: number): Uint8Array {
  const out = new Uint8Array(file.w * file.h * 4);
  const cel = file.cels.get(layer)?.get(frame);
  if (cel === undefined) return out;
  const op = (cel.opacity * file.layers[layer]!.opacity) / 255;
  for (let y = 0; y < cel.h; y++) {
    const dy = y + cel.y;
    if (dy < 0 || dy >= file.h) continue;
    for (let x = 0; x < cel.w; x++) {
      const dx = x + cel.x;
      if (dx < 0 || dx >= file.w) continue;
      const s = (y * cel.w + x) * 4;
      const d = (dy * file.w + dx) * 4;
      out[d] = cel.rgba[s]!;
      out[d + 1] = cel.rgba[s + 1]!;
      out[d + 2] = cel.rgba[s + 2]!;
      out[d + 3] = Math.round((cel.rgba[s + 3]! * op) / 255);
    }
  }
  return out;
}
