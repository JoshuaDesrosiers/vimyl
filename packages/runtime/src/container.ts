/**
 * The binary container of a precompiled bundle: a JSON header plus typed-array blobs.
 *
 * ```
 * offset 0   "GRDB"            magic
 * offset 4   u8 version (1)
 * offset 5   u8 flags          bit 0: the blobs are little-endian
 * offset 6   u16 reserved (0)
 * offset 8   u32 header length N (little-endian)
 * offset 12  N bytes of UTF-8 JSON  { "t": <tree>, "g": [ [path, tag], ... ] }
 * ...        zero padding to a multiple of 8
 * ...        blobs, each starting on a multiple of 8
 * ```
 *
 * The tree is the value with every typed array and every number JSON cannot hold (`-0`, `NaN`, `Infinity`; a `.grd` file can
 * contain `-0`) replaced by `null`, and `g` lists where those were and what to put back: a blob reference (`{ k: "a", c: kind,
 * o: offset, n: length }`) or a number (`{ k: "n", v: "-0" }`). Decoding is one native `JSON.parse` with no reviver (a reviver
 * runs a JS function for every value of the scene and made decoding six times slower) and a loop over the few listed places.
 * Typed arrays are views over the input bytes (no copy) when the platform allows it. A 4 kB atlas costs 4 kB, not a 12 kB list.
 *
 * `decodeContainer` never throws: a damaged or hostile file becomes `{ ok: false }`. The paths in `g` are followed only through
 * properties the parsed tree really has (so a path can not reach `__proto__`, `constructor` or anything inherited).
 */

const MAGIC = [0x47, 0x52, 0x44, 0x42] as const;
const VERSION = 1;
const PREAMBLE = 12;

type TypedArray = Int8Array | Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array;

interface ArrayKind {
  ctor: new (buffer: ArrayBufferLike, byteOffset: number, length: number) => TypedArray;
  bytes: number;
}

const KINDS: Readonly<Record<string, ArrayKind>> = {
  Int8Array: { ctor: Int8Array, bytes: 1 },
  Uint8Array: { ctor: Uint8Array, bytes: 1 },
  Uint8ClampedArray: { ctor: Uint8ClampedArray, bytes: 1 },
  Int16Array: { ctor: Int16Array, bytes: 2 },
  Uint16Array: { ctor: Uint16Array, bytes: 2 },
  Int32Array: { ctor: Int32Array, bytes: 4 },
  Uint32Array: { ctor: Uint32Array, bytes: 4 },
  Float32Array: { ctor: Float32Array, bytes: 4 },
  Float64Array: { ctor: Float64Array, bytes: 8 },
};

const hostIsLittleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const has = (o: object, k: PropertyKey): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** What {@link decodeContainer} returns. */
export type Decoded = { ok: true; value: unknown } | { ok: false; code: string; message: string };

/** Thrown inside the decoder and turned into `{ ok: false }` at its edge. */
class FormatError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Path = (string | number)[];
type Tag = { k: "n"; v: string } | { k: "a"; c: string; o: number; n: number };

function kindOf(v: unknown): string | null {
  if (!ArrayBuffer.isView(v) || v instanceof DataView) return null;
  const name = (v.constructor as { name?: string }).name ?? "";
  return has(KINDS, name) ? name : null;
}

const align8 = (n: number): number => (n + 7) & ~7;

/**
 * Encodes a value (plain objects, arrays, strings, numbers including `-0`, `NaN` and the infinities, booleans, `null` and typed
 * arrays). Properties whose value is `undefined` are left out, and a value with a `toJSON` (a `Date`) is written as its JSON,
 * both as `JSON.stringify` does. A `bigint`, function, symbol or class instance throws a `TypeError`: this is tooling for the
 * exporter, and a bundle that cannot round-trip must not be written.
 *
 * @example
 * const bytes = encodeContainer({ palette: new Uint32Array([0, 0xff0000ff]), name: "hud" });
 * decodeContainer(bytes); // { ok: true, value: { palette: Uint32Array [...], name: "hud" } }
 */
export function encodeContainer(value: unknown): Uint8Array {
  const blobs: { data: Uint8Array; offset: number }[] = [];
  const tags: [Path, Tag][] = [];
  let blobBytes = 0;

  const walk = (v: unknown, path: Path): unknown => {
    switch (typeof v) {
      case "bigint":
      case "function":
      case "symbol":
        throw new TypeError(`cannot encode a ${typeof v} (at ${JSON.stringify(path)})`);
      case "number":
        if (Number.isFinite(v) && !Object.is(v, -0)) return v;
        tags.push([path.slice(), { k: "n", v: Object.is(v, -0) ? "-0" : String(v) }]);
        return null;
      case "object": {
        if (v === null) return null;
        const kind = kindOf(v);
        if (kind !== null) {
          const view = v as TypedArray;
          const offset = align8(blobBytes);
          const data = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
          blobs.push({ data, offset });
          blobBytes = offset + data.length;
          tags.push([path.slice(), { k: "a", c: kind, o: offset, n: view.length }]);
          return null;
        }
        if (ArrayBuffer.isView(v)) throw new TypeError(`cannot encode a ${(v.constructor as { name?: string }).name ?? "view"} (at ${JSON.stringify(path)})`);
        const json = (v as { toJSON?: unknown }).toJSON;
        if (typeof json === "function") return walk((json as () => unknown).call(v), path);
        if (Array.isArray(v)) {
          const out: unknown[] = new Array<unknown>(v.length);
          for (let i = 0; i < v.length; i++) {
            path.push(i);
            const item = walk(v[i], path);
            path.pop();
            out[i] = item === undefined ? null : item;
          }
          return out;
        }
        const proto: unknown = Object.getPrototypeOf(v);
        if (proto !== Object.prototype && proto !== null) throw new TypeError(`cannot encode a ${(v.constructor as { name?: string }).name ?? "class instance"} (at ${JSON.stringify(path)})`);
        // `defineProperty`, so a key called `__proto__` becomes a property of the copy and not its prototype.
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(v)) {
          path.push(key);
          const item = walk((v as Record<string, unknown>)[key], path);
          path.pop();
          if (item !== undefined) Object.defineProperty(out, key, { value: item, enumerable: true, writable: true, configurable: true });
        }
        return out;
      }
      default:
        return v;
    }
  };

  const tree = walk(value, []);
  if (tree === undefined) throw new TypeError("cannot encode undefined");
  const headerBytes = new TextEncoder().encode(JSON.stringify({ t: tree, g: tags }));
  const blobStart = align8(PREAMBLE + headerBytes.length);
  const out = new Uint8Array(blobStart + blobBytes);
  out.set(MAGIC, 0);
  out[4] = VERSION;
  out[5] = hostIsLittleEndian ? 1 : 0;
  new DataView(out.buffer).setUint32(8, headerBytes.length, true);
  out.set(headerBytes, PREAMBLE);
  for (const b of blobs) out.set(b.data, blobStart + b.offset);
  return out;
}

/**
 * Decodes bytes made by {@link encodeContainer}. Typed arrays are views over `bytes` when their position is aligned for the
 * element size, and copies when it is not, so the result may share memory with the input: do not reuse the input buffer.
 *
 * @example
 * const r = decodeContainer(new Uint8Array(await (await fetch("hud.grdb")).arrayBuffer()));
 * if (!r.ok) console.error(r.message);
 */
export function decodeContainer(input: Uint8Array | ArrayBuffer): Decoded {
  try {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    return { ok: true, value: decode(bytes) };
  } catch (e) {
    if (e instanceof FormatError) return { ok: false, code: e.code, message: e.message };
    // JSON.parse errors, and a stack overflow on absurdly deep nesting.
    return { ok: false, code: "runtime/bundle-corrupt", message: `the bundle is damaged: ${e instanceof Error ? e.message : String(e)}` };
  }
}

const corrupt = (message: string): FormatError => new FormatError("runtime/bundle-corrupt", message);

function revive(tag: unknown, bytes: Uint8Array, blobStart: number): unknown {
  if (tag === null || typeof tag !== "object") throw corrupt("the bundle holds a value that is not valid");
  const t = tag as Record<string, unknown>;
  if (t["k"] === "n") {
    switch (t["v"]) {
      case "-0":
        return -0;
      case "NaN":
        return NaN;
      case "Infinity":
        return Infinity;
      case "-Infinity":
        return -Infinity;
      default:
        throw corrupt("the bundle holds a number that is not valid");
    }
  }
  if (t["k"] !== "a") throw corrupt("the bundle holds a value of an unknown kind");
  const name = t["c"];
  const offset = t["o"];
  const length = t["n"];
  if (typeof name !== "string" || !has(KINDS, name)) throw corrupt("the bundle holds a typed array of an unknown kind");
  const kind = KINDS[name]!;
  if (typeof offset !== "number" || typeof length !== "number" || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset % 8 !== 0) {
    throw corrupt("the bundle holds a typed array with a bad position");
  }
  const start = blobStart + offset;
  const byteLength = length * kind.bytes;
  if (start + byteLength > bytes.length) throw corrupt("the bundle is truncated: a typed array runs past the end of the file");
  const at = bytes.byteOffset + start;
  if (at % kind.bytes === 0) return new kind.ctor(bytes.buffer, at, length);
  // The input itself sits at an odd address (a subarray of a larger download): copy so the view is aligned.
  const copy = new Uint8Array(byteLength);
  copy.set(bytes.subarray(start, start + byteLength));
  return new kind.ctor(copy.buffer, 0, length);
}

function decode(bytes: Uint8Array): unknown {
  if (bytes.length < PREAMBLE || MAGIC.some((m, i) => bytes[i] !== m)) {
    throw new FormatError("runtime/bundle-format", "this is not a Griddle bundle (it does not start with GRDB)");
  }
  if (bytes[4] !== VERSION) {
    throw new FormatError("runtime/bundle-version", `this bundle uses container version ${bytes[4]}, but this player reads version ${VERSION}`);
  }
  if (((bytes[5]! & 1) === 1) !== hostIsLittleEndian) {
    throw new FormatError("runtime/bundle-endian", "this bundle was written for a processor with the other byte order");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = view.getUint32(8, true);
  if (headerLength > bytes.length - PREAMBLE) throw corrupt("the bundle is truncated: its header is longer than the file");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(PREAMBLE, PREAMBLE + headerLength));
  const blobStart = align8(PREAMBLE + headerLength);

  const header: unknown = JSON.parse(text);
  if (header === null || typeof header !== "object" || !has(header, "t") || !has(header, "g")) throw corrupt("the bundle's header has no tree");
  const { t: tree, g: tags } = header as { t: unknown; g: unknown };
  if (!Array.isArray(tags)) throw corrupt("the bundle's header has no list of typed arrays");

  // Deepest places first: a path may run through a value that is itself put back (it never does for the typed arrays, but a
  // damaged file may say so, and the order keeps the result well defined).
  const places = tags.map((entry): [Path, unknown] => {
    if (!Array.isArray(entry) || entry.length !== 2 || !Array.isArray(entry[0])) throw corrupt("the bundle's list of typed arrays is not valid");
    return [entry[0] as Path, entry[1]];
  });
  places.sort((a, b) => b[0].length - a[0].length);
  let root = tree;
  for (const [path, tag] of places) {
    const value = revive(tag, bytes, blobStart);
    if (path.length === 0) {
      root = value;
      continue;
    }
    let holder = root as Record<string | number, unknown>;
    for (let i = 0; i < path.length - 1; i++) {
      const step = path[i]!;
      if (holder === null || typeof holder !== "object" || (typeof step !== "string" && typeof step !== "number") || !has(holder, step)) throw corrupt("the bundle's list of typed arrays points at nothing");
      holder = holder[step] as Record<string | number, unknown>;
    }
    const last = path[path.length - 1]!;
    if (holder === null || typeof holder !== "object" || (typeof last !== "string" && typeof last !== "number") || !has(holder, last)) throw corrupt("the bundle's list of typed arrays points at nothing");
    // The place exists (it holds the `null` the encoder left), so this sets that property and nothing inherited.
    Object.defineProperty(holder, last, { value, enumerable: true, writable: true, configurable: true });
  }
  return root;
}
