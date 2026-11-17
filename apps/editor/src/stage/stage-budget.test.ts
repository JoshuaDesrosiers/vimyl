/**
 * Time budget of a stage drag (spec `editor-shell`, R9.1: input-to-paint of a stroke or drag <= 16 ms). The browser measures
 * the whole path in `e2e/editor/perf.spec.ts`; this test measures the editor's own JavaScript on every machine: one pointer
 * move through the controller (hit test, move op, document update, in-place scene patch, redraw of the paused scene) must
 * leave most of the 16 ms frame to the browser, so it is held to 4 ms at the 95th percentile.
 */
import { describe, expect, it, vi } from "vitest";
import { tryMount } from "@griddle/runtime";
import { TestContainer, testPage } from "../../../../packages/runtime/src/test-support";
import { hudEditor } from "../test-editor";
import { StageController, type ControllerDeps, type StagePointer } from "./stage-controller";

const MOVES = 400;
const P95_BUDGET_MS = 4;

describe("stage drag budget", () => {
  it(`one pointer move of a drag costs at most ${P95_BUDGET_MS} ms at p95 and the drag ends as one undo step`, async () => {
    const h = hudEditor();
    const t = testPage();
    const deps: ControllerDeps = {
      createSurface: () => new TestContainer(t.doc, 480, 320) as unknown as HTMLElement,
      attach: () => undefined,
      detach: () => undefined,
      mount: vi.fn(tryMount),
      mountOptions: { ...t.options(), a11y: false },
      schedule: (fn) => queueMicrotask(fn),
    };
    const stage = new StageController(h.editor, deps);
    const stop = stage.start();
    stage.model.setViewport(800, 500, 1);
    await stage.idle();
    const doc = h.project.activeDoc.value!;
    const at = (x: number, y: number): StagePointer => {
      const v = stage.model.view.value;
      return { x: (v.panX + x * v.zoom + v.zoom / 2) / v.dpr, y: (v.panY + y * v.zoom + v.zoom / 2) / v.dpr, button: 0, shift: false, ctrl: false };
    };
    const before = doc.text();
    stage.pointerDown(at(16, 48));
    expect(stage.dragging).toBe(true);
    const samples: number[] = [];
    for (let i = 0; i < MOVES + 50; i++) {
      // Every move lands on a different pixel than the one before, so every move is a real edit.
      const p = at(16 + (i % 2 === 0 ? 1 : -1) * (1 + (i % 9)), 48 + (i % 2 === 0 ? -1 : 1) * (1 + (i % 5)));
      const t0 = performance.now();
      stage.pointerMove(p);
      await Promise.resolve();
      if (i >= 50) samples.push(performance.now() - t0);
    }
    expect(doc.text()).not.toBe(before);
    stage.pointerUp();
    await stage.idle();
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)]!;
    console.log(`stage drag, editor JS per pointer move: median ${samples[samples.length >> 1]!.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms (budget ${P95_BUDGET_MS} ms)`);
    expect(p95).toBeLessThanOrEqual(P95_BUDGET_MS);
    // The whole drag is one command: one undo restores the document exactly.
    doc.undo();
    expect(doc.text()).toBe(before);
    stop();
  });
});
