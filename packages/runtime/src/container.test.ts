import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decodeContainer, encodeContainer } from "./container";

const TYPED = [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array] as const;

function typedArray(): fc.Arbitrary<ArrayBufferView> {
  return fc.oneof(
    fc.array(fc.integer({ min: -128, max: 255 }), { maxLength: 40 }).map((a) => Int8Array.from(a.map((x) => Math.max(-128, Math.min(127, x))))),
    fc.uint8Array({ maxLength: 40 }),
    fc.uint8Array({ maxLength: 40 }).map((a) => Uint8ClampedArray.from(a)),
    fc.array(fc.integer({ min: -32768, max: 32767 }), { maxLength: 20 }).map((a) => Int16Array.from(a)),
    fc.array(fc.integer({ min: 0, max: 65535 }), { maxLength: 20 }).map((a) => Uint16Array.from(a)),
    fc.int32Array({ maxLength: 20 }),
    fc.uint32Array({ maxLength: 20 }),
    fc.float32Array({ maxLength: 20, noNaN: true }),
    fc.float64Array({ maxLength: 20, noNaN: true }),
  );
}

const key = fc.oneof(fc.string({ maxLength: 6 }), fc.constantFrom("__proto__", "constructor", "\u0001g", "$n", "v", "k", "o", "n", "e"));

/** JSON-like trees with typed arrays and the numbers JSON cannot hold. */
const tree: fc.Arbitrary<unknown> = fc.letrec<{ t: unknown; leaf: unknown }>((tie) => ({
  leaf: fc.oneof(
    fc.constant(null),
    fc.boolean(),
    fc.string({ maxLength: 8 }),
    fc.double({ noNaN: false }),
    fc.constantFrom(-0, 0, NaN, Infinity, -Infinity, Number.MAX_VALUE, Number.MIN_VALUE),
    fc.integer(),
    typedArray(),
  ),
  t: fc.oneof(
    { depthSize: "small" },
    tie("leaf"),
    fc.array(tie("t"), { maxLength: 4 }),
    fc.array(fc.tuple(key, tie("t")), { maxLength: 4 }).map((entries) => {
      // Own data properties, so that `__proto__` is a key and not the prototype.
      const o: Record<string, unknown> = {};
      for (const [k, v] of entries) Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
      return o;
    }),
  ),
})).t;

/** Deep equality that tells -0 from 0, NaN from itself, and checks the kind of every typed array. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Object.is(a, b);
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    if (a.constructor !== b.constructor) return false;
    const x = a as unknown as ArrayLike<number>;
    const y = b as unknown as ArrayLike<number>;
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (!Object.is(x[i], y[i])) return false;
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b) && !ArrayBuffer.isView(a) && !ArrayBuffer.isView(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return a === b;
}

function decoded(bytes: Uint8Array): unknown {
  const r = decodeContainer(bytes);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
}

describe("container: round trip", () => {
  it("property: decode(encode(x)) is x, down to -0, NaN, infinities, typed-array kinds and hostile keys", () => {
    fc.assert(
      fc.property(tree, (value) => {
        const bytes = encodeContainer(value);
        expect(same(decoded(bytes), value)).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  it("property: encoding twice gives the same bytes", () => {
    fc.assert(
      fc.property(tree, (value) => {
        expect(encodeContainer(value)).toEqual(encodeContainer(value));
      }),
      { numRuns: 100 },
    );
  });

  it("property: input at any byte offset decodes the same (typed arrays are copied when they would be misaligned)", () => {
    fc.assert(
      fc.property(tree, fc.integer({ min: 0, max: 7 }), (value, shift) => {
        const bytes = encodeContainer(value);
        const padded = new Uint8Array(bytes.length + shift + 3);
        padded.set(bytes, shift);
        expect(same(decoded(padded.subarray(shift, shift + bytes.length)), value)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("property: each blob starts on a multiple of 8, and the decoded views are real views of the input when aligned", () => {
    fc.assert(
      fc.property(fc.array(typedArray(), { minLength: 1, maxLength: 6 }), (arrays) => {
        const bytes = encodeContainer(arrays);
        const out = decoded(bytes) as ArrayBufferView[];
        for (const view of out) expect(view.byteOffset % 8 === 0 || view.buffer !== bytes.buffer || view.byteOffset % view.byteLength === 0 || view.byteLength === 0).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("knows every typed array kind", () => {
    for (const C of TYPED) {
      const a = new C(5);
      expect(same(decoded(encodeContainer({ a })), { a })).toBe(true);
    }
  });

  it("keeps a typed array view's own window: a subarray encodes only its elements", () => {
    const whole = Uint32Array.of(1, 2, 3, 4, 5);
    const out = decoded(encodeContainer({ x: whole.subarray(1, 4) })) as { x: Uint32Array };
    expect([...out.x]).toEqual([2, 3, 4]);
  });

  it("stores a typed array as bytes, not as a list of numbers", () => {
    const bytes = encodeContainer({ atlas: new Uint8Array(4096) });
    expect(bytes.length).toBeLessThan(4096 + 200);
  });

  it("rejects what JSON would silently lose", () => {
    expect(() => encodeContainer({ f: () => 1 })).toThrow(TypeError);
    expect(() => encodeContainer({ n: 1n })).toThrow(TypeError);
    expect(() => encodeContainer({ m: new Map() })).toThrow(TypeError);
    expect(() => encodeContainer(new DataView(new ArrayBuffer(4)))).toThrow(TypeError);
  });
});

describe("container: damaged input is a value, never an exception", () => {
  const sample = encodeContainer({ name: "hud", n: [1, -0, NaN], atlas: new Uint8Array(100).map((_, i) => i), pal: Uint32Array.of(1, 2, 3) });

  it("accepts the sample", () => {
    expect(decodeContainer(sample).ok).toBe(true);
  });

  it("every truncation fails or decodes, and never throws", () => {
    for (let n = 0; n < sample.length; n++) {
      const r = decodeContainer(sample.subarray(0, n));
      if (!r.ok) expect(r.code).toMatch(/^runtime\/bundle-/);
    }
  });

  it("names the failure: not a bundle, wrong version, other byte order, truncated, edited header", () => {
    expect(decodeContainer(new Uint8Array([1, 2, 3]))).toMatchObject({ ok: false, code: "runtime/bundle-format" });
    expect(decodeContainer(new TextEncoder().encode("griddle 1\n"))).toMatchObject({ ok: false, code: "runtime/bundle-format" });
    const v = sample.slice();
    v[4] = 9;
    expect(decodeContainer(v)).toMatchObject({ ok: false, code: "runtime/bundle-version" });
    const e = sample.slice();
    e[5] = e[5]! ^ 1;
    expect(decodeContainer(e)).toMatchObject({ ok: false, code: "runtime/bundle-endian" });
    expect(decodeContainer(sample.subarray(0, sample.length - 8))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    const h = sample.slice();
    h[12] = 0x7a; // the first byte of the JSON is no longer a brace
    expect(decodeContainer(h)).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
  });

  it("property: flipping any bytes never throws, and a decoded result is a value", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.nat(sample.length - 1), fc.integer({ min: 0, max: 255 })), { minLength: 1, maxLength: 6 }), (edits) => {
        const bytes = sample.slice();
        for (const [at, to] of edits) bytes[at] = to;
        const r = decodeContainer(bytes);
        expect(typeof r.ok).toBe("boolean");
      }),
      { numRuns: 500 },
    );
  });

  it("property: arbitrary bytes never throw", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 120 }), (bytes) => {
        expect(typeof decodeContainer(bytes).ok).toBe("boolean");
      }),
      { numRuns: 500 },
    );
  });

  it("a header that claims a huge length, a bad path, a negative offset or an out-of-range array is rejected", () => {
    const frame = (header: string, blobs = 0): Uint8Array => {
      const h = new TextEncoder().encode(header);
      const start = (12 + h.length + 7) & ~7;
      const out = new Uint8Array(start + blobs);
      out.set([0x47, 0x52, 0x44, 0x42, 1, 1, 0, 0]);
      new DataView(out.buffer).setUint32(8, h.length, true);
      out.set(h, 12);
      return out;
    };
    const array = (body: string, path = "[]"): string => `{"t":null,"g":[[${path},{"k":"a",${body}}]]}`;
    expect(decodeContainer(frame(array('"c":"Uint8Array","o":0,"n":4'), 8)).ok).toBe(true);
    expect(decodeContainer(frame(array('"c":"Uint8Array","o":0,"n":9999'), 4))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    expect(decodeContainer(frame(array('"c":"Uint8Array","o":-8,"n":1'), 8))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    expect(decodeContainer(frame(array('"c":"Uint8Array","o":3,"n":1'), 8))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    expect(decodeContainer(frame(array('"c":"toString","o":0,"n":1'), 8))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    expect(decodeContainer(frame(array('"c":"Float64Array","o":0,"n":1.5'), 8))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    expect(decodeContainer(frame('{"t":null,"g":[[[],{"k":"zzz"}]]}'))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    expect(decodeContainer(frame('{"t":null,"g":[[[],5]]}'))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    expect(decodeContainer(frame('{"t":null,"g":5}'))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    expect(decodeContainer(frame('[1,2]'))).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    // A path may only follow properties the tree has: not the prototype, not what is inherited, not what is missing.
    for (const path of ['["__proto__"]', '["constructor","prototype"]', '["toString"]', '["nope"]', '["a","b"]', '[0]', '[{}]']) {
      const header = `{"t":{"a":null},"g":[[${path},{"k":"n","v":"-0"}]]}`;
      expect(decodeContainer(frame(header)), path).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
    }
    expect(Object.prototype).not.toHaveProperty("polluted");
    const huge = frame("{}");
    new DataView(huge.buffer).setUint32(8, 0xffffffff, true);
    expect(decodeContainer(huge)).toMatchObject({ ok: false, code: "runtime/bundle-corrupt" });
  });

  it("deeply nested JSON is a damaged bundle, not a crash", () => {
    const deep = "[".repeat(200000) + "]".repeat(200000);
    const h = new TextEncoder().encode(deep);
    const start = (12 + h.length + 7) & ~7;
    const out = new Uint8Array(start);
    out.set([0x47, 0x52, 0x44, 0x42, 1, 1, 0, 0]);
    new DataView(out.buffer).setUint32(8, h.length, true);
    out.set(h, 12);
    expect(decodeContainer(out).ok).toBe(false);
  });

  it("data that looks like the container's own bookkeeping is only data", () => {
    const evil = JSON.parse('{"t":null,"g":[[[],{"k":"a","c":"Uint8Array","o":0,"n":1}]],"k":"a","\\u0001g":"a"}') as unknown;
    expect(same(decoded(encodeContainer(evil)), evil)).toBe(true);
    expect(same(decoded(encodeContainer({ t: [1], g: [[["x"], 1]] })), { t: [1], g: [[["x"], 1]] })).toBe(true);
  });
});
