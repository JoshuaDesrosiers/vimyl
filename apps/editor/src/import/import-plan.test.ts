import { describe, expect, it } from "vitest";
import { parse, print, stripSpans, validate } from "@griddle/lang";
import { applyOps } from "../model/ops";
import { findNode } from "../model/tree";
import { TEST_REGISTRY, hudFile } from "../model/test-ops";
import { hudEditor } from "../test-editor";
import { importBytes } from "./import-action";
import { importFile } from "./import-core";
import { WorkerImporter, inlineImporter, type ImportWorkerLike } from "./import-client";
import { planImport } from "./import-plan";
import { encodeAseprite, encodePng, rgbaOf } from "./test-files";
import { failed, type ImportOutcome, type ImportRequest, type PaletteSpec } from "./types";

const ctx = { registry: TEST_REGISTRY };
const SWEETIE: PaletteSpec = {
  name: "sweetie",
  entries: [".  transparent", "k #1a1c2c", "w #f4f4f4", "r #b13e53"].map((l) => ({ char: l[0]!, color: l.slice(1).trim() })),
};
const K = [0x1a, 0x1c, 0x2c, 255];
const W = [0xf4, 0xf4, 0xf4, 255];
const R = [0xb1, 0x3e, 0x53, 255];

const req = (name: string, bytes: Uint8Array, palette: "auto" | "active" | "new" = "auto"): ImportRequest => ({ name, bytes, options: { palette }, active: SWEETIE });

/** Applies the plan to the HUD and checks the result is a valid file that prints and parses back to itself. */
function applyAndCheck(out: ImportOutcome, owner: string | null) {
  const file = hudFile();
  const plan = planImport(file, out, owner);
  expect(plan).not.toBeNull();
  const r = applyOps(file, plan!.ops, ctx)!;
  expect(r).not.toBeNull();
  const text = print(r.file, TEST_REGISTRY);
  const again = parse(text);
  expect(again.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  expect(validate(again.file, TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
  expect(stripSpans(again.file)).toEqual(stripSpans(r.file));
  // One command: the inverse operations restore the file exactly.
  expect(stripSpans(applyOps(r.file, r.inverse, ctx)!.file)).toEqual(stripSpans(file));
  return { plan: plan!, file: r.file, text };
}

describe("planning an import (R5)", () => {
  it("a PNG in the active palette adds a sprite and a node for it, and nothing else", () => {
    const out = importFile(req("ghost.png", encodePng(2, 2, rgbaOf([[K, W], [R, K]]))));
    const { plan, file, text } = applyAndCheck(out, "Hud");
    // `ghost` is taken by the HUD's sprite, so the new one is `ghost_2`.
    expect(plan.sprites).toEqual(["ghost_2"]);
    expect(plan.palette).toBe("sweetie");
    expect(text).toContain("sprite ghost_2 2x2 palette=sweetie {");
    expect(findNode(file, { owner: "Hud", id: "ghost_2" })!.props.sprite).toEqual({ t: "ident", v: "ghost_2" });
    expect(plan.summary).toMatch(/Imported 1 sprite \(ghost_2\), palette sweetie/);
    expect(plan.timelines).toEqual([]);
  });

  it("a new palette goes after the existing ones, with the sprite after the other sprites", () => {
    const out = importFile(req("blob.png", encodePng(2, 1, rgbaOf([[[10, 20, 30, 255], [200, 210, 220, 255]]]))));
    const { plan, file } = applyAndCheck(out, "Hud");
    const kinds = file.decls.map((d) => d.kind);
    const palette = kinds.indexOf("palette");
    expect(file.decls[palette + 1]!.kind).toBe("palette");
    expect(file.decls[palette + 1]).toMatchObject({ name: "blob_palette" });
    expect(plan.palette).toBe("blob_palette");
    const lastSprite = kinds.lastIndexOf("sprite");
    expect(file.decls[lastSprite]).toMatchObject({ kind: "sprite", name: "blob", palette: "blob_palette" });
    expect(plan.summary).toMatch(/new palette blob_palette with 2 colors/);
  });

  it("Aseprite layers, nine-slice rules and tags become sprites, rules, nodes and timelines", () => {
    const frames = [0, 1].map((i) => ({ duration: 125, cels: [{ layer: 0, w: 4, h: 4, pixels: rgbaOf(Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => (i === 0 ? K : W)))) }] }));
    const bytes = encodeAseprite({ w: 4, h: 4, layers: [{ name: "a" }], frames, tags: [{ name: "blink", from: 0, to: 1, repeat: 0 }], slices: [{ name: "a", x: 0, y: 0, w: 4, h: 4, center: { x: 1, y: 1, w: 2, h: 2 } }] });
    const out = importFile(req("btn.aseprite", bytes));
    const { plan, file, text } = applyAndCheck(out, "Hud");
    expect(plan.sprites).toEqual(["btn"]);
    expect(text).toContain("sprite btn 4x4 palette=sweetie fps=8 {");
    expect(text).toMatch(/nineslice btn\s+\{ top 1 right 1 bottom 1 left 1 fill stretch \}/);
    expect(plan.timelines).toEqual(["blink"]);
    expect(text).toMatch(/timeline blink 2f fps=8 loop/);
    expect(text).toMatch(/btn\.frame\s+0:0\s+1:1/);
    expect(file.decls.filter((d) => d.kind === "timeline").map((d) => d.kind === "timeline" && d.name)).toContain("blink");
    expect(plan.summary).toMatch(/1 nine-slice rule, 1 timeline/);
  });

  it("names stay unique when a file is imported again, and timelines are skipped when there is no artboard to put the sprite on", () => {
    const out = importFile(req("ghost.png", encodePng(1, 1, rgbaOf([[K]]))));
    const first = applyAndCheck(out, "Hud");
    const second = planImport(first.file, out, "Hud")!;
    expect(second.sprites).toEqual(["ghost_3"]);
    const noBoard = applyAndCheck(out, null);
    expect(noBoard.plan.nodes).toEqual([]);
    const bytes = encodeAseprite({ w: 1, h: 1, layers: [{ name: "a" }], frames: [{ cels: [{ layer: 0, w: 1, h: 1, pixels: rgbaOf([[K]]) }] }, { cels: [{ layer: 0, w: 1, h: 1, pixels: rgbaOf([[W]]) }] }], tags: [{ name: "t", from: 0, to: 1 }] });
    const tagged = applyAndCheck(importFile(req("blink.ase", bytes)), null);
    expect(tagged.plan.timelines).toEqual([]);
    expect(tagged.plan.summary).toMatch(/tags skipped: no artboard/);
    // A prefab is not an artboard either.
    expect(planImport(hudFile(), importFile(req("blink.ase", bytes)), "Gem")!.nodes).toEqual([]);
  });

  it("has nothing to plan for a failed import", () => {
    expect(planImport(hudFile(), failed([]), "Hud")).toBeNull();
  });
});

describe("the import action", () => {
  it("adds the import to the active document as one undoable command, in the page's importer", async () => {
    const h = hudEditor();
    const doc = h.project.activeDoc.value!;
    const before = doc.text();
    const ok = await importBytes(h.editor, "ghost.png", encodePng(2, 2, rgbaOf([[K, W], [R, K]])), "auto");
    expect(ok).toBe(true);
    expect(doc.history.depth).toBe(1);
    expect(doc.text()).toContain("sprite ghost_2 2x2 palette=sweetie");
    expect(h.editor.importNotes.value).toEqual([]);
    h.editor.undo();
    expect(doc.text()).toBe(before);
  });

  it("reports a file it cannot read, changes nothing, and keeps the notes for the panel", async () => {
    const h = hudEditor();
    const ok = await importBytes(h.editor, "bad.png", Uint8Array.of(1, 2, 3), "auto");
    expect(ok).toBe(false);
    expect(h.project.activeDoc.value!.history.depth).toBe(0);
    expect(h.editor.importNotes.value[0]!.message).toMatch(/not a PNG or Aseprite/);
  });
});

describe("the import worker client (R5.3)", () => {
  /** A worker that answers like `import.worker.ts`, optionally late. */
  class FakeWorker implements ImportWorkerLike {
    readonly posted: { id: number; request: ImportRequest }[] = [];
    terminated = false;
    private onMessage: ((e: { data: { id: number; outcome: ImportOutcome } }) => void) | null = null;
    private onError: ((e: { message?: string }) => void) | null = null;
    constructor(private readonly auto = true) {}
    postMessage(message: unknown): void {
      const m = message as { id: number; request: ImportRequest };
      this.posted.push(m);
      if (this.auto) queueMicrotask(() => this.onMessage?.({ data: { id: m.id, outcome: importFile(m.request) } }));
    }
    addEventListener(type: "message" | "error", listener: never): void {
      if (type === "message") this.onMessage = listener;
      else this.onError = listener;
    }
    terminate(): void {
      this.terminated = true;
    }
    crash(message: string): void {
      this.onError?.({ message });
    }
  }

  const png = encodePng(2, 1, rgbaOf([[K, W]]));

  it("sends each request with an id and resolves with the worker's outcome", async () => {
    const w = new FakeWorker();
    const importer = new WorkerImporter(() => w);
    const [a, b] = await Promise.all([importer.run(req("a.png", png)), importer.run(req("b.png", png))]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect(w.posted.map((p) => p.id)).toEqual([1, 2]);
    expect(a.sprites[0]!.name).toBe("a");
    expect(b.sprites[0]!.name).toBe("b");
  });

  it("a worker that stops answering is given up on with a reason, and the next import gets a new worker", async () => {
    const workers: FakeWorker[] = [];
    const importer = new WorkerImporter(() => {
      const w = new FakeWorker(workers.length > 0);
      workers.push(w);
      return w;
    }, 20);
    const stuck = await importer.run(req("a.png", png));
    expect(stuck.ok).toBe(false);
    expect(stuck.diagnostics[0]!.message).toMatch(/took too long/);
    expect(workers[0]!.terminated).toBe(true);
    expect((await importer.run(req("b.png", png))).ok).toBe(true);
    expect(workers).toHaveLength(2);
  });

  it("a crashed worker fails the waiting imports; dispose cancels them", async () => {
    const w = new FakeWorker(false);
    const importer = new WorkerImporter(() => w);
    const pending = importer.run(req("a.png", png));
    w.crash("out of memory");
    expect((await pending).diagnostics[0]!.message).toBe("out of memory");
    const w2 = new FakeWorker(false);
    const importer2 = new WorkerImporter(() => w2);
    const second = importer2.run(req("a.png", png));
    importer2.dispose();
    expect((await second).diagnostics[0]!.message).toMatch(/cancelled/);
  });

  it("without workers, the import runs on the calling thread", async () => {
    const importer = new WorkerImporter(() => {
      throw new Error("no workers here");
    });
    expect((await importer.run(req("a.png", png))).ok).toBe(true);
    expect((await inlineImporter.run(req("a.png", png))).sprites[0]!.name).toBe("a");
  });
});
