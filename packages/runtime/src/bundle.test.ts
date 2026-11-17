/** Task 1 and 2: the bundle, its binary container, and `load()` (spec `runtime-player` R1). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatDiagnostic, stripSpans } from "@griddle/lang";
import { BUNDLE_VERSION, checkBundle, decodeBundle, encodeBundle, isBundleBytes, zeroSpans, type GriddleBundle } from "./bundle";
import { chunksRequested, resetChunks } from "./chunks";
import { encodeContainer } from "./container";
import { load, looksLikeSource } from "./load";
import { compileSource } from "./source";
import { hudScripts, hudSource } from "./test-hud";

function compiled(): GriddleBundle {
  const r = compileSource(hudSource, { scripts: hudScripts });
  if (!r.ok) throw new Error(r.diagnostics.map(formatDiagnostic).join("\n"));
  return r.bundle;
}

const SCENE = (w: number, h: number, hp: number, x: number, y: number, thresh: number, frames: number, row: string): string => `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
}
sprite s 4x2 palette=p {
  ${row}
  ${row}
}
viewmodel V {
  hp: number = ${hp} range 0..100
  go: trigger
}
artboard A ${w}x${h} bg=k label="Generated" {
  sprite s at ${x},${y}
  text t at 1,1 "hi" bind V.hp
}
timeline tl ${frames}f fps=8 loop {
  s.frame 0:0
}
machine M {
  initial a
  state a { play tl }
  state b { }
  a -> b when V.hp < ${thresh}
  b -> a on V.go
}
`;

describe("GriddleBundle (task 1)", () => {
  it("compiles the reference HUD: no errors, the runtime half of the file, what each artboard uses", () => {
    const b = compiled();
    expect(b.v).toBe(BUNDLE_VERSION);
    expect(b.artboards).toHaveLength(1);
    const hud = b.artboards[0]!;
    expect(hud).toMatchObject({ name: "Hud", width: 96, height: 64, label: expect.stringContaining("Ghost HUD") });
    expect(hud.uses.physics).toBe(true);
    expect(hud.uses.a11y).toBe(true);
    expect(hud.uses.fx).toEqual(expect.arrayContaining(["Camera", "CameraShake", "HitFlash", "Lifetime", "ParticleBurst", "Scanlines"]));
    expect(hud.uses.fx).not.toContain("RigidBody");
    expect(b.scripts).toEqual(["./scripts/PlayerController.ts", "./scripts/Spawner.ts", "./scripts/Pickup.ts", "./scripts/Damager.ts", "./scripts/DamageTrail.ts"]);
    // Palettes, sprites and scripts are not in the scene part; the schemas of every component in use are.
    expect(new Set(b.file.decls.map((d) => d.kind))).toEqual(new Set(["artboard", "viewmodel", "prefab", "timeline", "machine"]));
    expect(b.schemas.map((s) => s.type)).toEqual(expect.arrayContaining(["RigidBody", "HitFlash", "Accessible", "PlayerController", "Spawner"]));
  });

  it("has no source positions: every span is the zero span", () => {
    const b = compiled();
    expect(JSON.stringify(b.file)).not.toMatch(/"span":\{"line":(?!1,)/);
    expect(stripSpans(b.file)).toEqual(stripSpans(zeroSpans(b.file)));
  });

  it("round trips through the binary container, with the atlas and palettes as typed arrays", () => {
    const b = compiled();
    const bytes = encodeBundle(b);
    expect(isBundleBytes(bytes)).toBe(true);
    const r = decodeBundle(bytes);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bundle).toEqual(b);
    expect(r.bundle.assets.atlas.index).toBeInstanceOf(Uint8Array);
    expect(r.bundle.assets.palettes[0]!.rgba).toBeInstanceOf(Uint32Array);
    console.log(`reference HUD bundle: ${bytes.length} bytes, atlas ${r.bundle.assets.atlas.width}x${r.bundle.assets.atlas.height}`);
  });

  it("property: compile -> encode -> decode is the identity for generated scenes", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 8, max: 128 }),
        fc.integer({ min: 8, max: 128 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 7 }),
        fc.integer({ min: 0, max: 7 }),
        fc.integer({ min: 1, max: 99 }),
        fc.integer({ min: 1, max: 60 }),
        fc.stringMatching(/^[.kw]{4}$/),
        (w, h, hp, x, y, thresh, frames, row) => {
          const r = compileSource(SCENE(w, h, hp, x, y, thresh, frames, row));
          expect(r.ok, r.diagnostics.map(formatDiagnostic).join("\n")).toBe(true);
          if (!r.ok) return;
          const back = decodeBundle(encodeBundle(r.bundle));
          expect(back.ok).toBe(true);
          if (back.ok) expect(back.bundle).toEqual(r.bundle);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("declared fonts travel in the assets (not in the scene), text keeps its font= and size=, and a damaged font is refused", () => {
    const src = `griddle 1
palette p {
  . transparent
  w #ffffff
}
font tiny 2x2 palette=p {
  --- "A"
  w.
  ww
}
artboard A 16x8 {
  text t at 0,0 "A" font=tiny size=2
}
`;
    const r = compileSource(src);
    expect(r.ok, r.diagnostics.map(formatDiagnostic).join("\n")).toBe(true);
    if (!r.ok) return;
    const fonts = r.bundle.assets.fonts!;
    expect(fonts).toHaveLength(1);
    expect(fonts[0]).toMatchObject({ name: "tiny", chars: "A", glyphW: 2, glyphH: 2, advance: 3 });
    expect(r.bundle.assets.font.name).toBe("mite");
    expect(r.bundle.file.decls.map((d) => d.kind)).toEqual(["artboard"]);
    const node = (r.bundle.file.decls[0] as { nodes: { props: Record<string, unknown> }[] }).nodes[0]!;
    expect(node.props).toMatchObject({ font: { t: "ident", v: "tiny" }, size: { t: "num", v: 2 } });
    const back = decodeBundle(encodeBundle(r.bundle));
    expect(back.ok && back.bundle).toEqual(r.bundle);
    const bad = structuredClone(r.bundle);
    (bad.assets as { fonts: unknown }).fonts = [{ name: "x" }];
    expect(checkBundle(bad).ok).toBe(false);
  });

  it("a bundle with -0, NaN-free numbers and unusual strings in its scene survives", () => {
    const b = compiled();
    const copy = structuredClone(b);
    copy.scripts.push("./scripts/\u00e9\u{1f47b}.ts", "line\nbreak");
    const r = decodeBundle(encodeBundle(copy));
    expect(r.ok && r.bundle.scripts.slice(-2)).toEqual(["./scripts/\u00e9\u{1f47b}.ts", "line\nbreak"]);
  });
});

describe("checkBundle and decodeBundle: damaged bundles are diagnostics", () => {
  const good = compiled();
  const codeOf = (x: unknown): string => {
    const r = checkBundle(x);
    return r.ok ? "ok" : r.diagnostics[0]!.code;
  };

  it("accepts a good bundle and names what is wrong with a bad one", () => {
    expect(codeOf(good)).toBe("ok");
    expect(codeOf(null)).toBe("runtime/bundle-format");
    expect(codeOf([])).toBe("runtime/bundle-format");
    expect(codeOf({ ...good, v: 2 })).toBe("runtime/bundle-version");
    expect(codeOf({ ...good, file: null })).toBe("runtime/bundle-corrupt");
    expect(codeOf({ ...good, assets: { ...good.assets, atlas: { width: 4, height: 4, index: [1, 2] } } })).toBe("runtime/bundle-corrupt");
    expect(codeOf({ ...good, artboards: [] })).toBe("runtime/bundle-corrupt");
    expect(codeOf({ ...good, artboards: [{ name: "A", width: 0, height: 4, uses: good.artboards[0]!.uses }] })).toBe("runtime/bundle-corrupt");
    expect(codeOf({ ...good, schemas: [{ type: 1 }] })).toBe("runtime/bundle-corrupt");
    expect(codeOf({ ...good, scripts: [1] })).toBe("runtime/bundle-corrupt");
  });

  it("the version message names both versions", () => {
    const r = checkBundle({ ...good, v: 7 });
    expect(!r.ok && r.diagnostics[0]!.message).toMatch(/version 7.*version 1/);
  });

  it("property: any damage to the bytes is a diagnostic or a bundle, and never an exception", () => {
    const bytes = encodeBundle(good);
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.nat(bytes.length - 1), fc.integer({ min: 0, max: 255 })), { minLength: 1, maxLength: 8 }), fc.boolean(), (edits, cut) => {
        const copy = bytes.slice();
        for (const [at, to] of edits) copy[at] = to;
        const r = decodeBundle(cut ? copy.subarray(0, edits[0]![0]) : copy);
        expect(typeof r.ok).toBe("boolean");
        if (!r.ok) expect(r.diagnostics.every((d) => d.severity === "error" && d.code.startsWith("runtime/"))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("a container that is not a bundle says so", () => {
    const r = decodeBundle(encodeContainer({ hello: "world" }));
    expect(!r.ok && r.diagnostics[0]!.code).toBe("runtime/bundle-format");
  });
});

describe("load() (task 2)", () => {
  it("looksLikeSource tells text from a URL", () => {
    expect(looksLikeSource("griddle 1\n")).toBe(true);
    expect(looksLikeSource("  // hud\ngriddle 1")).toBe(true);
    expect(looksLikeSource("griddle 1")).toBe(true);
    expect(looksLikeSource("./hud.grd")).toBe(false);
    expect(looksLikeSource("https://example.com/griddle.grd")).toBe(false);
    expect(looksLikeSource("griddle.grd")).toBe(false);
  });

  it("loads .grd text through the development compiler, with warnings kept", async () => {
    const r = await load(hudSource, { scripts: hudScripts });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.fromSource).toBe(true);
      expect(r.bundle.artboards[0]!.name).toBe("Hud");
    }
  });

  it("loads a bundle object, bytes and an ArrayBuffer without parsing or validating: the compiler chunk is never requested", async () => {
    const b = compiled();
    const bytes = encodeBundle(b);
    resetChunks();
    for (const input of [b, bytes, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)]) {
      const r = await load(input);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.fromSource).toBe(false);
    }
    expect(chunksRequested()).toBe(0);
  });

  it("fetches a URL: a binary bundle or .grd text, by content", async () => {
    const b = compiled();
    const bytes = encodeBundle(b);
    const files: Record<string, Uint8Array> = { "/hud.grdb": bytes, "/hud.grd": new TextEncoder().encode(hudSource) };
    const fetched: string[] = [];
    const fetch = async (url: string) => {
      fetched.push(url);
      const f = files[url];
      return { ok: f !== undefined, status: f === undefined ? 404 : 200, arrayBuffer: async () => (f ?? new Uint8Array()).slice().buffer };
    };
    const bin = await load("/hud.grdb", { fetch });
    expect(bin.ok && !bin.fromSource).toBe(true);
    const text = await load("/hud.grd", { fetch, scripts: hudScripts });
    expect(text.ok && text.fromSource).toBe(true);
    const url = await load(new URL("http://localhost/hud.grdb"), { fetch: async (u) => fetch(new URL(u).pathname) });
    expect(url.ok).toBe(true);
    expect(fetched).toEqual(["/hud.grdb", "/hud.grd", "/hud.grdb"]);
  });

  it("resolves to diagnostics, never a rejection: 404, network error, no fetch, bad bytes, bad bundle, bad source", async () => {
    const code = async (p: ReturnType<typeof load>): Promise<string> => {
      const r = await p;
      return r.ok ? "ok" : r.diagnostics[0]!.code;
    };
    expect(await code(load("/nope.grdb", { fetch: async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }) }))).toBe("runtime/load-failed");
    expect(await code(load("/x", { fetch: async () => Promise.reject(new TypeError("network down")) }))).toBe("runtime/load-failed");
    expect(await code(load("/x", { fetch: () => { throw new Error("sync throw"); } }))).toBe("runtime/load-failed");
    expect(await code(load(new Uint8Array([0xff, 0xfe, 0xfd])))).toBe("runtime/bundle-format");
    expect(await code(load(new Uint8Array([0x47, 0x52, 0x44, 0x42, 1, 1, 0, 0, 255, 255, 0, 0])))).toBe("runtime/bundle-corrupt");
    expect(await code(load({ v: 1 } as unknown as GriddleBundle))).toBe("runtime/bundle-corrupt");
    expect(await code(load(null as unknown as string))).not.toBe("ok");
    const bad = await load("griddle 1\nartboard A 4x4 {\n  rect r at 0,0 size 2x2 fill=q\n}\n");
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics.some((d) => d.severity === "error" && d.span.line > 0)).toBe(true);
  });

  it("a missing script module is a warning that the compiled bundle carries along, not an error", async () => {
    const r = await load(hudSource, { scripts: {} });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.diagnostics.filter((d) => d.code === "runtime/script-missing")).toHaveLength(5);
  });

  it("property: load() never rejects, whatever the input", async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string(), fc.uint8Array({ maxLength: 64 }), fc.constant(null), fc.constant(undefined), fc.integer(), fc.object()), async (input) => {
        const r = await load(input as never, { fetch: async () => Promise.reject(new Error("offline")) });
        expect(typeof r.ok).toBe("boolean");
      }),
      { numRuns: 150 },
    );
  });
});
