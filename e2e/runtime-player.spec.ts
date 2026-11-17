/**
 * The runtime player in real browsers (spec `runtime-player`, task 9, requirements R2, R3, R4, R5, R6).
 *
 * The harness is bundled with code splitting (so each optional piece of the player, and Rapier with its wasm, is a chunk of its
 * own, as in a real app) and served from memory under `http://griddle.test/`, together with demo scenes compiled to binary
 * bundles the way an exporter does. Every test runs on the WebGL2 backend and on the forced Canvas2D backend.
 *
 * - `mount()` of a bundle by URL: integer scale, `image-rendering: pixelated`, the canvas named by the artboard, the DOM mirror.
 * - View model writes, triggers and pointer hover reach the machines and the mirror; both backends draw the same pixels.
 * - Fit: the scale follows the container, also at a fractional device pixel ratio (125%).
 * - Loading: a scene without physics never requests Rapier; one with physics requests it once and runs on a page that is not
 *   cross-origin isolated; only the fx components a scene uses are fetched.
 * - `<griddle-player>` inside `<iframe sandbox="allow-scripts">` (opaque origin, no storage, no isolation).
 * - React: server markup, hydration without a mismatch, `data` diffed into the same player, unmount releases the canvas.
 * - 20 mount/destroy cycles leave no canvas, mirror or WebGL context behind.
 *
 * Run: `pnpm e2e` (all browsers), or `pnpm e2e --project=chromium`.
 */
import { join } from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";
import { build } from "esbuild";
import type { StartOptions } from "./harness/runtime-entry";
import type {} from "../packages/react/src/harness";

const ORIGIN = "http://griddle.test";
const files = new Map<string, { body: Buffer; type: string }>();
/** Chunks that hold Rapier: each embeds the wasm and is megabytes large. */
const rapierChunks = new Set<string>();

const root = join(__dirname, "..");

// The expectations below are written for one device pixel per CSS pixel (WebKit's device profile has two); the fractional-ratio tests set their own.
test.use({ deviceScaleFactor: 1 });

test.beforeAll(async () => {
  const common = { bundle: true, splitting: true, format: "esm", platform: "browser", target: "es2022", outdir: "/out", chunkNames: "chunks/[name]-[hash]", write: false, logLevel: "silent" } as const;
  const results = await Promise.all([
    build({ ...common, entryPoints: [join(__dirname, "harness", "runtime-entry.ts")], entryNames: "[name]" }),
    build({ ...common, entryPoints: [join(root, "packages", "react", "src", "harness.tsx")], entryNames: "react-harness", jsx: "automatic" }),
  ]);
  for (const [i, result] of results.entries()) {
    for (const f of result.outputFiles) {
      const name = f.path.replace(/\\/g, "/").replace(/^.*\/out\//, "");
      files.set(name, { body: Buffer.from(f.contents), type: "text/javascript" });
      // The Rapier chunks of the player harness (the first build); the React harness has its own, which these pages never load.
      if (i === 0 && f.contents.length > 1_000_000) rapierChunks.add(name);
    }
  }
  // The demo scenes, compiled in Node exactly as an exporter would.
  const made = await build({ entryPoints: [join(__dirname, "harness", "make-bundles.ts")], bundle: true, platform: "node", format: "cjs", write: false, logLevel: "silent" });
  const mod = { exports: {} as { bundles: Record<string, Uint8Array>; sources: Record<string, string> } };
  new Function("module", "exports", "require", made.outputFiles[0]!.text)(mod, mod.exports, require);
  for (const [name, bytes] of Object.entries(mod.exports.bundles)) files.set(name, { body: Buffer.from(bytes), type: "application/octet-stream" });
  for (const [name, text] of Object.entries(mod.exports.sources)) files.set(name, { body: Buffer.from(text), type: "text/plain" });
  const page = (script: string): string =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Griddle</title></head><body style="margin:0"><main><h1>Griddle</h1><div id="stage"></div><div id="react-root"></div></main><script type="module" src="/${script}"></script></body></html>`;
  files.set("index.html", { body: Buffer.from(page("runtime-entry.js")), type: "text/html" });
  files.set("react.html", { body: Buffer.from(page("react-harness.js")), type: "text/html" });
});

interface Session {
  requests: string[];
  consoleWarnings: string[];
}

/** Opens a harness page, serving everything from memory. `failRapier` aborts the Rapier chunks. */
async function open(page: Page, path = "index.html", failRapier = false): Promise<Session> {
  const session: Session = { requests: [], consoleWarnings: [] };
  page.on("request", (r) => session.requests.push(new URL(r.url()).pathname.slice(1)));
  page.on("console", (m) => {
    if (m.type() === "warning" || m.type() === "error") session.consoleWarnings.push(m.text());
  });
  await page.route(`${ORIGIN}/**`, async (route: Route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || "index.html";
    const f = files.get(name);
    if (f === undefined) return route.fulfill({ status: 404, body: "not found" });
    if (failRapier && rapierChunks.has(name)) return route.abort("failed");
    return route.fulfill({ status: 200, contentType: f.type, body: f.body, headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto(`${ORIGIN}/${path}`);
  await page.waitForFunction(() => "griddleRuntime" in window || "griddleReact" in window);
  return session;
}

const start = (page: Page, o: StartOptions) => page.evaluate((opts) => window.griddleRuntime.start(opts), o);
const step = (page: Page, n = 1) => page.evaluate((frames) => window.griddleRuntime.step(frames), n);
const facts = (page: Page) => page.evaluate(() => window.griddleRuntime.facts());

for (const backend of ["webgl2", "canvas2d"] as const) {
  test.describe(`runtime player on ${backend}`, () => {
    test("mount() of a bundle by URL: integer scale, pixelated, named canvas, the DOM mirror", async ({ page }) => {
      await open(page);
      const s = await start(page, { src: "/demo.grdb", backend, width: 480, height: 320 });
      expect(s.errors).toEqual([]);
      expect(s.kind).toBe(backend);
      expect(s.scale).toBe(5);
      expect([s.canvas.w, s.canvas.h]).toEqual([480, 320]);
      expect(s.canvas.cssW).toBe("480px");
      expect(s.canvas.imageRendering).toMatch(/pixelated|crisp-edges/);
      expect(s.canvas.role).toBe("application");
      expect(s.canvas.label).toMatch(/^Demo scene/);
      await expect(page.getByRole("progressbar", { name: "Health" })).toHaveAttribute("aria-valuenow", "72");
      await expect(page.getByRole("button", { name: "Start" })).toHaveCount(1);
    });

    test("the development path: .grd text by URL is compiled on load", async ({ page }) => {
      await open(page);
      const s = await start(page, { src: "/demo.grd", backend, width: 480, height: 320 });
      expect(s.errors).toEqual([]);
      expect(s.kind).toBe(backend);
      await expect(page.getByRole("progressbar", { name: "Health" })).toHaveAttribute("aria-valuenow", "72");
    });

    test("view model writes, triggers and hover reach the machine and the mirror", async ({ page }) => {
      await open(page);
      await start(page, { src: "/demo.grdb", backend, width: 480, height: 320 });
      await page.evaluate(() => window.griddleRuntime.setHp(10));
      await step(page, 4);
      await expect(page.getByRole("progressbar", { name: "Health" })).toHaveAttribute("aria-valuenow", "10");
      expect((await facts(page)).states).toContain("low");

      expect(await page.evaluate(() => window.griddleRuntime.fire("Player.isHurt"))).toBe(true);
      await step(page, 3);
      expect((await facts(page)).states).toContain("hurt");

      await page.evaluate(() => window.griddleRuntime.setHp(90));
      await step(page, 40);
      await page.getByRole("button", { name: "Start" }).hover();
      await step(page, 3);
      expect((await facts(page)).states).toContain("glow");
      await page.mouse.move(470, 310);
      await step(page, 3);
      const states = (await facts(page)).states;
      expect(states.lastIndexOf("idle")).toBeGreaterThan(states.indexOf("glow"));
    });

    test("the player runs by itself: frames advance, physics moves the box, pause stops it", async ({ page }) => {
      await open(page);
      await start(page, { src: "/demo.grdb", backend, width: 480, height: 320 });
      await expect.poll(async () => (await facts(page)).boxY!).toBeGreaterThan(5);
      const a = await facts(page);
      expect(a.playing).toBe(true);
      expect(a.errors).toEqual([]);
    });

    test("fit integer: the scale follows the container, always whole", async ({ page }) => {
      await open(page);
      await start(page, { src: "/demo.grdb", backend, width: 480, height: 320 });
      for (const [w, h, scale] of [[300, 200, 3], [100, 100, 1], [960, 640, 10], [500, 330, 5]] as const) {
        const s = await page.evaluate(([cw, ch]) => window.griddleRuntime.resize(cw, ch), [w, h] as const);
        expect(s.scale).toBe(scale);
        expect([s.canvas.w, s.canvas.h]).toEqual([96 * scale, 64 * scale]);
      }
    });

    test("fit contain letterboxes at the whole scale: the canvas fills the container", async ({ page }) => {
      await open(page);
      const s = await start(page, { src: "/demo.grdb", backend, fit: "contain", width: 500, height: 400 });
      expect(s.scale).toBe(5);
      expect([s.canvas.w, s.canvas.h]).toEqual([500, 400]);
    });

    test("20 mount/destroy cycles leave no canvas, mirror or element behind, and no WebGL context warning", async ({ page, browserName }) => {
      const session = await open(page);
      const r = await page.evaluate((b) => window.griddleRuntime.cycles({ src: "/demo.grdb", backend: b, width: 480, height: 320 }, 20), backend);
      expect(r.canvases).toBe(0);
      expect(r.mirrors).toBe(0);
      expect(r.stageChildren).toBe(0);
      expect(r.kinds).toEqual(Array(20).fill(backend));
      // Chromium and Firefox give a context back when `loseContext()` is called. WebKit counts a context until its canvas is collected, so
      // after 16 players in a row it logs that the oldest (already destroyed) context is being dropped. Nothing is live: the checks above hold.
      if (browserName !== "webkit") expect(session.consoleWarnings.filter((w) => /too many active webgl contexts/i.test(w))).toEqual([]);
    });
  });
}

test.describe("both backends draw the same pixels through the player", () => {
  test("the same scene, 30 fixed steps, byte-identical", async ({ page }) => {
    await open(page);
    const hashes: number[] = [];
    for (const backend of ["webgl2", "canvas2d"] as const) {
      const s = await start(page, { src: "/demo.grdb", backend, autoplay: false, width: 480, height: 320 });
      expect(s.kind).toBe(backend);
      await step(page, 30);
      hashes.push(await page.evaluate(() => window.griddleRuntime.hash()));
    }
    expect(hashes[0]).toBe(hashes[1]);
    expect(hashes[0]).not.toBe(0);
  });
});

test.describe("loading (R1.3, R2.3, R6.3)", () => {
  test("a scene without physics never requests Rapier, or the physics and unused fx components", async ({ page }) => {
    const session = await open(page);
    const s = await start(page, { src: "/plain.grdb", width: 480, height: 320 });
    expect(s.errors).toEqual([]);
    const names = session.requests.join("\n");
    for (const name of rapierChunks) expect(names, name).not.toContain(name);
    expect(names).not.toMatch(/rigid-body|box-collider|hit-flash|damage-trail|scanlines/);
    expect(names).toMatch(/camera-/);
    expect(names).not.toMatch(/source-/);
  });

  test("a scene with physics requests Rapier once, however many players start, and runs on a page that is not cross-origin isolated", async ({ page }) => {
    const session = await open(page);
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(false);
    for (let i = 0; i < 3; i++) {
      const s = await start(page, { src: "/demo.grdb", width: 480, height: 320 });
      expect(s.errors).toEqual([]);
    }
    await expect.poll(async () => (await facts(page)).boxY!).toBeGreaterThan(5);
    // One Rapier build (the standard one; the deterministic one is for artboards that ask), fetched once for three players.
    const fetched = [...rapierChunks].filter((name) => session.requests.includes(name));
    expect(fetched).toHaveLength(1);
    expect(session.requests.filter((r) => r === fetched[0])).toHaveLength(1);
    expect(session.requests.filter((r) => /hit-flash-/.test(r))).toHaveLength(1);
    expect(session.requests.filter((r) => /rigid-body-/.test(r))).toHaveLength(1);
  });

  test("a Rapier chunk that fails to load is a diagnostic: the scene runs without physics", async ({ page }) => {
    await open(page, "index.html", true);
    const s = await start(page, { src: "/demo.grdb", width: 480, height: 320 });
    expect(s.errors.join()).toContain("physics/load-failed");
    await step(page, 20);
    expect((await facts(page)).boxY).toBe(0);
  });

  test("a bundle that is not found is a diagnostic from mount(), not an unhandled rejection", async ({ page }) => {
    await open(page);
    const unhandled: string[] = [];
    page.on("pageerror", (e) => unhandled.push(e.message));
    const message = await page.evaluate(async () => {
      try {
        await window.griddleRuntime.start({ src: "/nope.grdb" });
        return "mounted";
      } catch (e) {
        return (e as Error).message;
      }
    });
    expect(message).toMatch(/mount failed.*404/);
    expect(unhandled).toEqual([]);
  });
});

test.describe("fractional device pixel ratio (125%)", () => {
  test.use({ deviceScaleFactor: 1.25 });
  for (const backend of ["webgl2", "canvas2d"] as const) {
    test(`${backend}: the backing store is the artboard times a whole scale in device pixels`, async ({ page }) => {
      await open(page);
      const s = await start(page, { src: "/demo.grdb", backend, width: 400, height: 300 });
      expect(s.dpr).toBe(1.25);
      expect(s.scale).toBe(5);
      expect([s.canvas.w, s.canvas.h]).toEqual([480, 320]);
      expect(s.canvas.cssW).toBe("384px");
      expect(s.canvas.cssH).toBe("256px");
      const box = await page.locator("canvas").boundingBox();
      expect(box!.width).toBeCloseTo(384, 1);
      expect(box!.height).toBeCloseTo(256, 1);
    });
  }
});

test.describe("<griddle-player> (R4) in a sandboxed iframe (R6.3)", () => {
  const SRCDOC = `<!doctype html><html lang="en"><body style="margin:0">
<script type="module" src="${ORIGIN}/runtime-entry.js"></script>
<griddle-player id="p" src="${ORIGIN}/demo.grdb" artboard="Demo" data-player-hp="33" style="width:480px;height:320px"></griddle-player>
</body></html>`;

  for (const backend of ["auto", "canvas2d"] as const) {
    test(`attributes, data-* values, events, physics, no storage, no isolation (backend ${backend})`, async ({ page }) => {
      await open(page);
      await page.evaluate(
        ([doc, b]) => {
          const f = document.createElement("iframe");
          f.id = "sandbox";
          f.setAttribute("sandbox", "allow-scripts");
          f.width = "500";
          f.height = "340";
          f.srcdoc = (doc as string).replace('artboard="Demo"', `artboard="Demo" backend="${b}"`);
          document.body.append(f);
        },
        [SRCDOC, backend] as const,
      );
      const frame = await (await page.waitForSelector("#sandbox")).contentFrame();
      expect(frame).not.toBeNull();
      await frame!.waitForFunction(() => (document.getElementById("p") as unknown as { player: unknown } | null)?.player != null, undefined, { timeout: 30_000 });

      const info = await frame!.evaluate(async () => {
        const el = document.getElementById("p") as unknown as { player: { kind: string; scale: number; settings: unknown; data(n: string): { hp: number }; scene: { find(id: string): { slot: number }; py: Float32Array; time: { frame: number } } }; shadowRoot: ShadowRoot; whenReady(): Promise<unknown> };
        await el.whenReady();
        let storage = "available";
        try {
          void localStorage.length;
        } catch {
          storage = "blocked";
        }
        const canvas = el.shadowRoot.querySelector("canvas")!;
        const p = el.player;
        return {
          kind: p.kind,
          hp: p.data("Player").hp,
          isolated: window.crossOriginIsolated,
          origin: window.origin,
          storage,
          canvasW: canvas.width,
          canvasInShadow: canvas.getRootNode() === el.shadowRoot,
          mirrorInShadow: el.shadowRoot.querySelectorAll('[role="progressbar"]').length,
          settings: p.settings !== null,
          pageHasCanvas: document.querySelectorAll("body > canvas").length,
        };
      });
      expect(info.origin).toBe("null");
      expect(info.isolated).toBe(false);
      expect(info.storage).toBe("blocked");
      expect(info.hp).toBe(33);
      expect(info.canvasInShadow).toBe(true);
      expect(info.mirrorInShadow).toBe(1);
      expect(info.settings).toBe(true);
      expect(info.pageHasCanvas).toBe(0);
      expect(info.canvasW % 96).toBe(0);
      if (backend === "canvas2d") expect(info.kind).toBe("canvas2d");

      // The scene runs: physics moves the box.
      await frame!.waitForFunction(() => {
        const el = document.getElementById("p") as unknown as { player: { scene: { find(id: string): { slot: number }; py: Float32Array } } };
        const s = el.player.scene;
        return s.py[s.find("box").slot]! > 5;
      });

      // `data-*` changes after mount are written, and the machine reacts; the element reports it as an event.
      const states = await frame!.evaluate(async () => {
        const el = document.getElementById("p")!;
        const seen: string[] = [];
        el.addEventListener("griddle-state", (e) => seen.push((e as CustomEvent<{ state: string }>).detail.state));
        el.setAttribute("data-player-hp", "10");
        await new Promise((r) => setTimeout(r, 300));
        return seen;
      });
      expect(states).toContain("low");
    });
  }
});

test.describe("React (R5)", () => {
  for (const backend of ["webgl2", "canvas2d"] as const) {
    test(`server markup, hydration without a mismatch, data diffed into the same player, unmount (${backend})`, async ({ page }) => {
      await open(page, "react.html");
      const h = await page.evaluate((b) => window.griddleReact.hydrate("/demo.grdb", b), backend);
      expect(h.serverHtml).toBe('<div data-griddle="" style="width:480px;height:320px"></div>');
      expect(h.sameElement).toBe(true);
      expect(h.consoleErrors).toEqual([]);
      expect(h.kind).toBe(backend);
      expect(h.canvases).toBe(1);
      expect(h.mirrors).toBe(1);
      await expect(page.getByRole("progressbar", { name: "Health" })).toHaveAttribute("aria-valuenow", "40");

      const changed = await page.evaluate(() => window.griddleReact.setData("/demo.grdb", 10));
      expect(changed.samePlayer).toBe(true);
      expect(changed.hp).toBe(10);
      expect(changed.progress).toBe("10");
      expect(await page.evaluate(() => window.griddleReact.states())).toContain("low");

      expect((await page.evaluate(() => window.griddleReact.unmount())).canvases).toBe(0);
      await expect(page.getByRole("progressbar")).toHaveCount(0);
    });
  }
});
