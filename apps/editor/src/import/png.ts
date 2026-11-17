/**
 * A PNG decoder for pixel art: exact bytes in, exact RGBA out.
 *
 * The browser's own decoders (`createImageBitmap`, `<img>`) may color-manage and premultiply, which changes pixel values; pixel art
 * needs the file's bytes as they are, so this reads the chunks itself (all color types and bit depths, Adam7 interlacing, `tRNS`
 * transparency). Only the zlib inflate comes from `fflate`. Problems are diagnostics, never exceptions.
 */
import { unzlibSync } from "fflate";
import { diag, ZERO_SPAN, type Diagnostic } from "@griddle/lang";

/** A decoded image: `rgba` is `w * h * 4` bytes, straight (not premultiplied) alpha, row 0 on top. */
export interface RawImage {
  w: number;
  h: number;
  rgba: Uint8Array;
}

/** The result of decoding. */
export type PngResult = { ok: true; image: RawImage } | { ok: false; diagnostics: Diagnostic[] };

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** True when the bytes start with the PNG signature. */
export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && SIGNATURE.every((b, i) => bytes[i] === b);
}

function fail(message: string, hint?: string): PngResult {
  return { ok: false, diagnostics: [diag("error", "import/png", message, ZERO_SPAN, hint)] };
}

/** Channels per pixel for each PNG color type. */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** The Adam7 passes: `[x0, y0, dx, dy]`. */
const ADAM7: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Removes the PNG row filters of one image (or pass) in place. `bpp` is bytes per complete pixel (at least 1). */
function unfilter(data: Uint8Array, offset: number, rows: number, stride: number, bpp: number): boolean {
  let prev = -1;
  let at = offset;
  for (let y = 0; y < rows; y++) {
    const type = data[at]!;
    const row = at + 1;
    for (let i = 0; i < stride; i++) {
      const x = data[row + i]!;
      const a = i >= bpp ? data[row + i - bpp]! : 0;
      const b = prev >= 0 ? data[prev + i]! : 0;
      const c = prev >= 0 && i >= bpp ? data[prev + i - bpp]! : 0;
      let v: number;
      switch (type) {
        case 0:
          v = x;
          break;
        case 1:
          v = x + a;
          break;
        case 2:
          v = x + b;
          break;
        case 3:
          v = x + ((a + b) >> 1);
          break;
        case 4:
          v = x + paeth(a, b, c);
          break;
        default:
          return false;
      }
      data[row + i] = v & 255;
    }
    prev = row;
    at += stride + 1;
  }
  return true;
}

/**
 * Decodes a PNG file.
 *
 * @example
 * const r = decodePng(bytes);
 * if (r.ok) console.log(r.image.w, r.image.h);
 */
export function decodePng(bytes: Uint8Array): PngResult {
  if (!isPng(bytes)) return fail("this is not a PNG file", "check the file; PNG files start with the bytes 89 50 4E 47");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let w = 0;
  let h = 0;
  let depth = 0;
  let type = -1;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  let seenEnd = false;
  try {
    while (pos + 8 <= bytes.length && !seenEnd) {
      const len = view.getUint32(pos);
      const name = String.fromCharCode(bytes[pos + 4]!, bytes[pos + 5]!, bytes[pos + 6]!, bytes[pos + 7]!);
      const body = bytes.subarray(pos + 8, pos + 8 + len);
      if (body.length !== len) return fail("the PNG file is cut short", "the file may be damaged; export it again");
      pos += 12 + len;
      if (name === "IHDR" && len >= 13) {
        const head = new DataView(body.buffer, body.byteOffset, body.byteLength);
        w = head.getUint32(0);
        h = head.getUint32(4);
        depth = body[8]!;
        type = body[9]!;
        interlace = body[12]!;
      } else if (name === "PLTE") palette = body;
      else if (name === "tRNS") trns = body;
      else if (name === "IDAT") idat.push(body);
      else if (name === "IEND") seenEnd = true;
    }
  } catch {
    return fail("the PNG file is damaged");
  }
  if (w < 1 || h < 1 || type < 0) return fail("the PNG file has no header");
  if (w * h > 64 * 1024 * 1024) return fail(`the image is ${w}x${h}, too big to import`, "pixel art is small; scale it down first");
  const channels = CHANNELS[type];
  if (channels === undefined || ![1, 2, 4, 8, 16].includes(depth)) return fail(`unsupported PNG format (color type ${type}, ${depth} bits)`);
  if (type === 3 && palette === null) return fail("the PNG file has no palette");
  if (idat.length === 0) return fail("the PNG file has no image data");

  let raw: Uint8Array;
  try {
    const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
    let o = 0;
    for (const c of idat) {
      joined.set(c, o);
      o += c.length;
    }
    raw = unzlibSync(joined);
  } catch {
    return fail("the PNG image data is damaged", "the file may be damaged; export it again");
  }

  const bitsPerPixel = channels * depth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const rgba = new Uint8Array(w * h * 4);
  const sample = (base: number, x: number, c: number): number => {
    const bit = (x * channels + c) * depth;
    const at = base + (bit >> 3);
    // 8 and 16 bit samples are whole bytes (a 16 bit sample keeps its high byte); smaller ones are packed.
    if (depth >= 8) return raw[at]!;
    const shift = 8 - depth - (bit & 7);
    return (raw[at]! >> shift) & ((1 << depth) - 1);
  };
  const scale = (v: number): number => (depth >= 8 ? v : Math.round((v * 255) / ((1 << depth) - 1)));
  const trnsGray = trns !== null && type === 0 && trns.length >= 2 ? (trns[0]! << 8) | trns[1]! : -1;
  const trnsRgb = trns !== null && type === 2 && trns.length >= 6 ? [(trns[0]! << 8) | trns[1]!, (trns[2]! << 8) | trns[3]!, (trns[4]! << 8) | trns[5]!] : null;
  /** The whole sample, as `tRNS` colors are written (16 bits for a 16 bit image). */
  const wide = (base: number, x: number, c: number): number => {
    const at = base + (((x * channels + c) * depth) >> 3);
    return depth === 16 ? (raw[at]! << 8) | raw[at + 1]! : sample(base, x, c);
  };

  const put = (px: number, py: number, base: number, x: number): void => {
    let r: number;
    let g: number;
    let b: number;
    let a = 255;
    switch (type) {
      case 0: {
        r = g = b = scale(sample(base, x, 0));
        if (trnsGray >= 0 && wide(base, x, 0) === trnsGray) a = 0;
        break;
      }
      case 2:
        r = scale(sample(base, x, 0));
        g = scale(sample(base, x, 1));
        b = scale(sample(base, x, 2));
        if (trnsRgb !== null && wide(base, x, 0) === trnsRgb[0] && wide(base, x, 1) === trnsRgb[1] && wide(base, x, 2) === trnsRgb[2]) a = 0;
        break;
      case 3: {
        const i = sample(base, x, 0);
        r = palette![i * 3] ?? 0;
        g = palette![i * 3 + 1] ?? 0;
        b = palette![i * 3 + 2] ?? 0;
        a = trns !== null && i < trns.length ? trns[i]! : 255;
        break;
      }
      case 4:
        r = g = b = scale(sample(base, x, 0));
        a = scale(sample(base, x, 1));
        break;
      default:
        r = scale(sample(base, x, 0));
        g = scale(sample(base, x, 1));
        b = scale(sample(base, x, 2));
        a = scale(sample(base, x, 3));
        break;
    }
    const o = (py * w + px) * 4;
    rgba[o] = r;
    rgba[o + 1] = g;
    rgba[o + 2] = b;
    rgba[o + 3] = a;
  };

  if (interlace === 0) {
    const stride = Math.ceil((w * bitsPerPixel) / 8);
    if (raw.length < (stride + 1) * h) return fail("the PNG image data is too short");
    if (!unfilter(raw, 0, h, stride, bpp)) return fail("the PNG file uses an unknown row filter");
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, y * (stride + 1) + 1, x);
  } else if (interlace === 1) {
    let offset = 0;
    for (const [x0, y0, dx, dy] of ADAM7) {
      const pw = Math.ceil((w - x0) / dx);
      const ph = Math.ceil((h - y0) / dy);
      if (pw <= 0 || ph <= 0) continue;
      const stride = Math.ceil((pw * bitsPerPixel) / 8);
      if (raw.length < offset + (stride + 1) * ph) return fail("the PNG image data is too short");
      if (!unfilter(raw, offset, ph, stride, bpp)) return fail("the PNG file uses an unknown row filter");
      for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) put(x0 + x * dx, y0 + y * dy, offset + y * (stride + 1) + 1, x);
      offset += (stride + 1) * ph;
    }
  } else return fail("the PNG file uses an unknown interlace method");
  return { ok: true, image: { w, h, rgba } };
}
