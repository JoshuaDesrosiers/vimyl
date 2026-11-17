/**
 * Physics in real browsers (spec `physics-rapier`, requirements R1 and R5).
 *
 * The harness is bundled with code splitting, so Rapier and its embedded wasm land in chunks of
 * their own, and served from memory under `http://griddle.test/`. The tests watch the network:
 *
 * - a scene without physics components never requests those chunks (R1.1);
 * - a scene with them requests the standard build, or the deterministic one when the artboard says so;
 * - the page is not cross-origin isolated and has no `SharedArrayBuffer`, and physics still runs (R1.2);
 * - a chunk that fails to load is a diagnostic, and the scene runs without physics (R1.3);
 * - positions are floats and the drawn pixel is `Math.round` of them (R5.1), the same in every browser.
 *
 * Run: `pnpm e2e` (all browsers), or `pnpm e2e --project=chromium`.
 */
import { join } from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";
import { build } from "esbuild";
import type { PhysicsRunOptions, PhysicsRunResult } from "./harness/physics-entry";

const ORIGIN = "http://griddle.test";
const files = new Map<string, { body: Buffer; type: string }>();
/** Names of the chunks that hold Rapier: each embeds the wasm and is megabytes large. */
const rapierChunks = new Set<string>();

test.beforeAll(async () => {
  const result = await build({
    entryPoints: [join(__dirname, "harness", "physics-entry.ts")],
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outdir: "/out",
    entryNames: "[name]",
    chunkNames: "chunks/[name]-[hash]",
    write: false,
    logLevel: "silent",
  });
  for (const f of result.outputFiles) {
    const name = f.path.replace(/\\/g, "/").replace(/^.*\/out\//, "");
    files.set(name, { body: Buffer.from(f.contents), type: "text/javascript" });
    if (f.contents.length > 1_000_000) rapierChunks.add(name);
  }
  files.set("index.html", { body: Buffer.from('<!doctype html><html><body><script type="module" src="/physics-entry.js"></script></body></html>'), type: "text/html" });
});

/** The state hash of the scene of the determinism test, after 300 frames. Node produces the same number. */
const GOLDEN_HASH = 3419748474;

const ARENA = (body: string, physics = ""): string => `griddle 1\nartboard A 96x64 {\n  ${physics}\n${body}\n}\n`;
const FLOOR = "  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }";
const BOX = "  rect box at 10,0 size 10x12 fill=k {\n    RigidBody { }\n    BoxCollider { width: 10  height: 11  offsetX: 1  offsetY: 1 }\n  }";
const PLAIN = "  rect plain at 10,0 size 10x12 fill=k\n  group g";

interface Session {
  requests: string[];
  run(source: string, options?: PhysicsRunOptions): Promise<PhysicsRunResult>;
}

/** Opens the harness page, serving everything from memory. `failRapier` aborts the Rapier chunks. */
async function open(page: Page, failRapier = false): Promise<Session> {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(new URL(r.url()).pathname.slice(1)));
  await page.route(`${ORIGIN}/**`, async (route: Route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || "index.html";
    const f = files.get(name);
    if (f === undefined) return route.fulfill({ status: 404, body: "not found" });
    if (failRapier && rapierChunks.has(name)) return route.abort("failed");
    return route.fulfill({ status: 200, contentType: f.type, body: f.body, headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto(`${ORIGIN}/index.html`);
  await page.waitForFunction(() => "griddlePhysics" in window);
  return {
    requests,
    run: (source, options = {}) => page.evaluate(([s, o]) => window.griddlePhysics.run(s, o), [source, options] as const),
  };
}

const rapierRequests = (s: Session): string[] => s.requests.filter((r) => rapierChunks.has(r));

test.describe("lazy loading (R1.1)", () => {
  test("a scene without physics components never requests Rapier", async ({ page }) => {
    const s = await open(page);
    expect(rapierChunks.size).toBeGreaterThanOrEqual(2);
    const r = await s.run(ARENA(PLAIN), { ids: ["plain"] });
    expect(r.physics).toBe(false);
    expect(r.positions.plain).toEqual([10, 0]);
    expect(rapierRequests(s)).toEqual([]);
  });

  test("a scene with physics requests the standard build, once, and only when it is loaded", async ({ page }) => {
    const s = await open(page);
    expect(rapierRequests(s)).toEqual([]);
    const r = await s.run(ARENA(`${FLOOR}\n${BOX}`), { ids: ["box"] });
    expect(r.physics).toBe(true);
    expect(r.deterministic).toBe(false);
    expect(rapierRequests(s).length).toBeGreaterThanOrEqual(1);
    const first = rapierRequests(s).length;
    // A second scene shares the loaded module: no new request.
    await s.run(ARENA(`${FLOOR}\n${BOX}`), { ids: ["box"] });
    expect(rapierRequests(s)).toHaveLength(first);
  });

  test("the deterministic setting requests the deterministic build instead", async ({ page }) => {
    const s = await open(page);
    const std = await s.run(ARENA(`${FLOOR}\n${BOX}`));
    const standardChunks = new Set(rapierRequests(s));
    const det = await s.run(ARENA(`${FLOOR}\n${BOX}`, "physics { deterministic true }"));
    expect(std.deterministic).toBe(false);
    expect(det.deterministic).toBe(true);
    const all = new Set(rapierRequests(s));
    expect(all.size).toBeGreaterThan(standardChunks.size);
  });
});

test.describe("compatibility (R1.2)", () => {
  test("runs on a page that is not cross-origin isolated and has no SharedArrayBuffer", async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as unknown as { SharedArrayBuffer?: unknown }).SharedArrayBuffer;
    });
    const s = await open(page);
    const r = await s.run(ARENA(`${FLOOR}\n${BOX}`), { ids: ["box"] });
    expect(r.crossOriginIsolated).toBe(false);
    expect(r.sharedArrayBuffer).toBe("undefined");
    expect(r.physics).toBe(true);
    expect(r.diagnostics).toEqual([]);
    expect(r.pixels.box).toEqual([10, 42]);
  });
});

test.describe("a failed load (R1.3)", () => {
  test("is a diagnostic, and the scene runs without physics", async ({ page }) => {
    const s = await open(page, true);
    const r = await s.run(ARENA(`${FLOOR}\n${BOX}`), { ids: ["box"] });
    expect(r.physics).toBe(false);
    expect(r.diagnostics).toContain("physics/load-failed");
    // Nothing fell, nothing threw.
    expect(r.positions.box).toEqual([10, 0]);
  });
});

test.describe("pixels (R5)", () => {
  test("a box falls onto the floor, rests on a whole pixel, and the drawn pixel is the rounded position", async ({ page }) => {
    const s = await open(page);
    const r = await s.run(ARENA(`${FLOOR}\n${BOX}`), { ids: ["box"], frames: 240 });
    expect(r.bodies).toBe(2);
    expect(r.pixels.box).toEqual([10, 42]);
    const [x, y] = r.positions.box!;
    expect(Math.abs(x - 10)).toBeLessThan(1e-3);
    expect(Math.abs(y - 42)).toBeLessThan(0.05);
    // Mid-fall the position is a float; the pixel is its rounding.
    const mid = await s.run(ARENA(`${FLOOR}\n${BOX}`), { ids: ["box"], frames: 20 });
    const [, my] = mid.positions.box!;
    expect(Number.isInteger(my)).toBe(false);
    expect(mid.pixels.box![1]).toBe(Math.round(my));
  });

  test("the same input gives the same state hash in every browser, run after run (deterministic build)", async ({ page }) => {
    const s = await open(page);
    const src = ARENA(`${FLOOR}\n${BOX}\n  rect ball at 40,0 size 8x8 fill=k {\n    RigidBody { }\n    CircleCollider { radius: 4  restitution: 0.6 }\n  }`, "physics { deterministic true }");
    const a = await s.run(src, { frames: 300, velocity: { id: "ball", x: 30, y: -40 } });
    const b = await s.run(src, { frames: 300, velocity: { id: "ball", x: 30, y: -40 } });
    expect(a.hash).toBe(b.hash);
    // The deterministic build gives the same bits on every platform: this is the hash Node computes for the
    // same scene (`determinism.test.ts`, "a fixed scene has a fixed hash"), in every browser.
    expect(a.hash).toBe(GOLDEN_HASH);
  });
});
