/**
 * TEST-ONLY encoders: PNG and Aseprite files built from pixels, so the importers are tested on bytes written independently of the
 * readers (every PNG filter, color type, bit depth and Adam7; Aseprite cels raw, linked and compressed, tags, slices and palettes).
 */
import { zlibSync } from "fflate";

class Writer {
  readonly bytes: number[] = [];
  u8(n: number): this {
    this.bytes.push(n & 255);
    return this;
  }
  u16(n: number): this {
    return this.u8(n).u8(n >> 8);
  }
  i16(n: number): this {
    return this.u16(n & 0xffff);
  }
  u32(n: number): this {
    return this.u16(n & 0xffff).u16(n >>> 16);
  }
  i32(n: number): this {
    return this.u32(n >>> 0);
  }
  str(s: string): this {
    const b = new TextEncoder().encode(s);
    this.u16(b.length);
    for (const x of b) this.u8(x);
    return this;
  }
  raw(b: ArrayLike<number>): this {
    for (let i = 0; i < b.length; i++) this.u8(b[i]!);
    return this;
  }
  zeros(n: number): this {
    for (let i = 0; i < n; i++) this.u8(0);
    return this;
  }
  get length(): number {
    return this.bytes.length;
  }
}

// ------------------------------------------------------------------ PNG

export interface PngOptions {
  /** PNG color type: 0 gray, 2 RGB, 3 palette, 4 gray+alpha, 6 RGBA. Default 6. */
  type?: 0 | 2 | 3 | 4 | 6;
  /** Bits per sample. Default 8. */
  depth?: 1 | 2 | 4 | 8 | 16;
  /** Row filter: a PNG filter type 0..4, or `mixed` to cycle through all of them. Default 0. */
  filter?: 0 | 1 | 2 | 3 | 4 | "mixed";
  interlace?: boolean;
  /** For type 3: the palette (`rgb` triples) and per-entry alpha. */
  palette?: number[][];
  alpha?: number[];
  /** For types 0 and 2: the color that `tRNS` makes transparent. */
  transparent?: number[];
}

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: ArrayLike<number>): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(name: string, body: ArrayLike<number>): number[] {
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const head = [...name].map((c) => c.charCodeAt(0));
  const data = [...head, ...Array.from(body)];
  return [...be(body.length), ...data, ...be(crc32(data))];
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Filters one row (`row` bytes, the previous unfiltered row `prev`) with PNG filter `type`. */
function filterRow(type: number, row: Uint8Array, prev: Uint8Array | null, bpp: number): number[] {
  const out = [type];
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp]! : 0;
    const b = prev === null ? 0 : prev[i]!;
    const c = prev === null || i < bpp ? 0 : prev[i - bpp]!;
    const x = row[i]!;
    const v = type === 0 ? x : type === 1 ? x - a : type === 2 ? x - b : type === 3 ? x - ((a + b) >> 1) : x - paeth(a, b, c);
    out.push(v & 255);
  }
  return out;
}

/** Packs samples (each `depth` bits, `channels` per pixel) of one row into bytes. */
function packRow(samples: number[], depth: number): Uint8Array {
  if (depth === 8) return Uint8Array.from(samples);
  if (depth === 16) return Uint8Array.from(samples.flatMap((s) => [s >> 8, s & 255]));
  const out = new Uint8Array(Math.ceil((samples.length * depth) / 8));
  samples.forEach((s, i) => {
    const bit = i * depth;
    out[bit >> 3]! |= s << (8 - depth - (bit & 7));
  });
  return out;
}

/**
 * Encodes pixels as a PNG. `rgba` is `w * h * 4` bytes; for gray types the red channel is the gray value, and for type 3 each pixel's
 * red channel is its palette index. Samples are written at `depth` bits (an 8 bit value is scaled down for smaller depths).
 *
 * @example
 * const bytes = encodePng(2, 1, Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 128), { type: 6 });
 */
export function encodePng(w: number, h: number, rgba: Uint8Array, o: PngOptions = {}): Uint8Array {
  const type = o.type ?? 6;
  const depth = o.depth ?? 8;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const maxIn = (1 << Math.min(depth, 8)) - 1;
  const scale = (v: number): number => (depth === 16 ? v * 257 : depth === 8 || type === 3 ? v : Math.round((v * maxIn) / 255));
  const pixel = (x: number, y: number): number[] => {
    const i = (y * w + x) * 4;
    const [r, g, b, a] = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!, rgba[i + 3]!];
    switch (type) {
      case 0:
        return [scale(r)];
      case 2:
        return [scale(r), scale(g), scale(b)];
      case 3:
        return [r];
      case 4:
        return [scale(r), scale(a)];
      default:
        return [scale(r), scale(g), scale(b), scale(a)];
    }
  };
  const bpp = Math.max(1, (channels * depth) >> 3);
  const encodeImage = (xs: number[], ys: number[]): number[] => {
    const out: number[] = [];
    let prev: Uint8Array | null = null;
    ys.forEach((y, n) => {
      const row = packRow(xs.flatMap((x) => pixel(x, y)), depth);
      const f = o.filter === "mixed" ? n % 5 : (o.filter ?? 0);
      out.push(...filterRow(f, row, prev, bpp));
      prev = row;
    });
    return out;
  };
  let data: number[] = [];
  if (o.interlace === true) {
    for (const [x0, y0, dx, dy] of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let x = x0; x < w; x += dx) xs.push(x);
      for (let y = y0; y < h; y += dy) ys.push(y);
      if (xs.length > 0 && ys.length > 0) data = data.concat(encodeImage(xs, ys));
    }
  } else {
    data = encodeImage(Array.from({ length: w }, (_, x) => x), Array.from({ length: h }, (_, y) => y));
  }
  const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const ihdr = [...be32(w), ...be32(h), depth, type, 0, 0, o.interlace === true ? 1 : 0];
  const parts: number[][] = [[137, 80, 78, 71, 13, 10, 26, 10], chunk("IHDR", ihdr)];
  if (type === 3) {
    parts.push(chunk("PLTE", (o.palette ?? []).flat()));
    if (o.alpha !== undefined) parts.push(chunk("tRNS", o.alpha));
  } else if (o.transparent !== undefined) {
    parts.push(chunk("tRNS", o.transparent.flatMap((v) => [v >> 8, v & 255])));
  }
  parts.push(chunk("IDAT", zlibSync(Uint8Array.from(data))), chunk("IEND", []));
  return Uint8Array.from(parts.flat());
}

// ------------------------------------------------------------------ Aseprite

export interface AseLayerSpec {
  name: string;
  /** Default true. */
  visible?: boolean;
  /** 0 image, 1 group, 2 tilemap. Default 0. */
  type?: number;
  level?: number;
  opacity?: number;
}

export interface AseCelSpec {
  layer: number;
  x?: number;
  y?: number;
  w: number;
  h: number;
  /** Pixel bytes in the file's color depth (RGBA 4 bytes, gray 2, indexed 1 per pixel). */
  pixels: Uint8Array;
  opacity?: number;
  /** `raw` (0), `zlib` (2, default) or a frame to link to (1). */
  kind?: "raw" | "zlib" | { linkTo: number };
}

export interface AseTagSpec {
  name: string;
  from: number;
  to: number;
  direction?: number;
  repeat?: number;
}

export interface AseSliceSpec {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  center?: { x: number; y: number; w: number; h: number };
}

export interface AseSpec {
  w: number;
  h: number;
  /** 32 (RGBA), 16 (gray) or 8 (indexed). Default 32. */
  depth?: 8 | 16 | 32;
  layers: AseLayerSpec[];
  /** Per frame: its duration and cels. */
  frames: { duration?: number; cels: AseCelSpec[] }[];
  tags?: AseTagSpec[];
  slices?: AseSliceSpec[];
  /** `[r, g, b, a]` per index, for indexed files. */
  palette?: number[][];
  transparentIndex?: number;
}

function aseChunk(type: number, body: Writer): number[] {
  const w = new Writer();
  w.u32(body.length + 6).u16(type).raw(body.bytes);
  return w.bytes;
}

/**
 * Encodes an Aseprite file following the format specification.
 *
 * @example
 * const bytes = encodeAseprite({ w: 2, h: 1, layers: [{ name: "body" }], frames: [{ cels: [{ layer: 0, w: 2, h: 1, pixels: Uint8Array.of(255, 0, 0, 255, 0, 0, 0, 0) }] }] });
 */
export function encodeAseprite(s: AseSpec): Uint8Array {
  const depth = s.depth ?? 32;
  const frames: number[][] = [];
  s.frames.forEach((f, fi) => {
    const chunks: number[][] = [];
    if (fi === 0) {
      s.layers.forEach((l) => {
        const b = new Writer();
        b.u16((l.visible === false ? 0 : 1) | 2).u16(l.type ?? 0).u16(l.level ?? 0).u16(0).u16(0).u16(0).u8(l.opacity ?? 255).zeros(3).str(l.name);
        chunks.push(aseChunk(0x2004, b));
      });
      if (s.palette !== undefined) {
        const b = new Writer();
        b.u32(s.palette.length).u32(0).u32(s.palette.length - 1).zeros(8);
        for (const c of s.palette) b.u16(0).u8(c[0]!).u8(c[1]!).u8(c[2]!).u8(c[3] ?? 255);
        chunks.push(aseChunk(0x2019, b));
      }
      if (s.tags !== undefined && s.tags.length > 0) {
        const b = new Writer();
        b.u16(s.tags.length).zeros(8);
        for (const t of s.tags) b.u16(t.from).u16(t.to).u8(t.direction ?? 0).u16(t.repeat ?? 0).zeros(6).zeros(3).u8(0).str(t.name);
        chunks.push(aseChunk(0x2018, b));
      }
      for (const sl of s.slices ?? []) {
        const b = new Writer();
        b.u32(1).u32(sl.center === undefined ? 0 : 1).u32(0).str(sl.name);
        b.u32(0).i32(sl.x).i32(sl.y).u32(sl.w).u32(sl.h);
        if (sl.center !== undefined) b.i32(sl.center.x).i32(sl.center.y).u32(sl.center.w).u32(sl.center.h);
        chunks.push(aseChunk(0x2022, b));
      }
    }
    for (const c of f.cels) {
      const b = new Writer();
      const kind = c.kind ?? "zlib";
      b.u16(c.layer).i16(c.x ?? 0).i16(c.y ?? 0).u8(c.opacity ?? 255).u16(kind === "raw" ? 0 : kind === "zlib" ? 2 : 1).i16(0).zeros(5);
      if (typeof kind === "object") b.u16(kind.linkTo);
      else {
        b.u16(c.w).u16(c.h);
        b.raw(kind === "raw" ? c.pixels : zlibSync(c.pixels));
      }
      chunks.push(aseChunk(0x2005, b));
    }
    const body = chunks.flat();
    const fh = new Writer();
    fh.u32(body.length + 16).u16(0xf1fa).u16(chunks.length).u16(f.duration ?? 100).zeros(2).u32(chunks.length);
    frames.push([...fh.bytes, ...body]);
  });
  const rest = frames.flat();
  const h = new Writer();
  h.u32(128 + rest.length).u16(0xa5e0).u16(s.frames.length).u16(s.w).u16(s.h).u16(depth).u32(1).u16(100).u32(0).u32(0).u8(s.transparentIndex ?? 0).zeros(3).u16(s.palette?.length ?? 0).u8(1).u8(1).i16(0).i16(0).u16(16).u16(16).zeros(84);
  return Uint8Array.from([...h.bytes, ...rest]);
}

/** RGBA bytes of an image given as rows of `[r, g, b, a]` cells. */
export function rgbaOf(rows: number[][][]): Uint8Array {
  return Uint8Array.from(rows.flatMap((row) => row.flatMap((c) => [c[0]!, c[1]!, c[2]!, c[3] ?? 255])));
}
