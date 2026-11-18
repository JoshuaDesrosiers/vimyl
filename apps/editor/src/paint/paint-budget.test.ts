/**
 * Time budgets of painting (spec `editor-paint`, R6; `quality-bar.md`: editor input-to-paint of a pencil stroke <= 16 ms).
 *
 * - **Stroke latency.** One animation frame of a stroke: three pointer samples (a pointer's coalesced events), the stroke's dirty
 *   rectangle pushed to the atlas as one patch, and the runtime's redraw of the paused scene. The browser's own time for the pixels is
 *   measured in `e2e/editor/paint.spec.ts`; this test holds the editor's JavaScript to 4 ms at the 95th percentile, which leaves
 *   most of the 16 ms frame to the browser. It also checks the rule that a paint op updates only the touched texels: one atlas patch
 *   per frame, never larger than the sprite.
 * - **Flood fill.** A fill of a 256 x 256 sprite takes at most 5 ms (R6.2), in the worst shapes for a scanline fill: one big region,
 *   a long snake, and many seeds.
 */
import { describe, expect, it, vi } from "vitest";
import { tryMount } from "@griddle/runtime";
import { TestContainer, testPage } from "../../../../packages/runtime/src/test-support";
import { StageController, type ControllerDeps, type StagePointer } from "../stage/stage-controller";
import { hudEditor } from "../test-editor";
import { floodFill } from "./fill";

const FILL_BUDGET_MS = 5;
const STROKE_P95_BUDGET_MS = 4;
const COMMIT_BUDGET_MS = 16;

function p95(samples: number[]): number {
  const s = samples.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length * 0.95)]!;
}

function median(samples: number[]): number {
  const s = samples.slice().sort((a, b) => a - b);
  return s[s.length >> 1]!;
}

describe("flood fill budget (R6.2)", () => {
  const N = 256;
  const shapes: Record<string, () => Uint16Array> = {
    "one region": () => new Uint16Array(N * N).fill(46),
    // Walls every other row with one gap, alternating sides: one region shaped like a snake 128 rows long.
    snake: () => {
      const d = new Uint16Array(N * N).fill(46);
      for (let y = 1; y < N; y += 2) for (let x = 0; x < N; x++) d[y * N + x] = 107;
      for (let y = 1; y < N; y += 2) d[y * N + (((y >> 1) & 1) === 0 ? N - 1 : 0)] = 46;
      return d;
    },
    // Walls every other column, open at the top row: many vertical runs hang off one seed row.
    comb: () => {
      const d = new Uint16Array(N * N).fill(46);
      for (let x = 1; x < N; x += 2) for (let y = 1; y < N; y++) d[y * N + x] = 107;
      return d;
    },
    "random noise": () => {
      const d = new Uint16Array(N * N);
      let s = 12345;
      for (let i = 0; i < d.length; i++) {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0;
        d[i] = (s >>> 16) % 7 === 0 ? 107 : 46;
      }
      return d;
    },
  };

  for (const [name, make] of Object.entries(shapes)) {
    it(`${name}: a ${N}x${N} fill takes at most ${FILL_BUDGET_MS} ms (p95)`, () => {
      const base = make();
      const samples: number[] = [];
      // The seed is a pixel of the biggest region (found once): the budget is for filling something big.
      let seed = 0;
      for (let i = 0; i < base.length; i += 997) {
        if (base[i] === 46 && floodFill(base.slice(), N, N, i % N, (i / N) | 0, 119, () => undefined) > 20000) {
          seed = i;
          break;
        }
      }
      let filled = 0;
      for (let run = 0; run < 45; run++) {
        const d = base.slice();
        const t0 = performance.now();
        filled = floodFill(d, N, N, seed % N, (seed / N) | 0, 119, () => undefined);
        if (run >= 5) samples.push(performance.now() - t0);
      }
      expect(filled).toBeGreaterThan(20000);
      console.log(`flood fill ${N}x${N}, ${name}: ${filled} pixels, median ${median(samples).toFixed(2)} ms, p95 ${p95(samples).toFixed(2)} ms (budget ${FILL_BUDGET_MS} ms)`);
      expect(p95(samples)).toBeLessThanOrEqual(FILL_BUDGET_MS);
    });
  }
});

describe("stroke latency budget (R6.1)", () => {
  it(`a frame of a pencil stroke costs at most ${STROKE_P95_BUDGET_MS} ms of editor JavaScript at p95, one atlas patch per frame, and each stroke is one command`, async () => {
    const h = hudEditor();
    h.editor.stagePaint.value = true;
    const t = testPage({ webgl2: false });
    const frames: (() => void)[] = [];
    const manual = { on: false };
    const deps: ControllerDeps = {
      createSurface: () => new TestContainer(t.doc, 480, 320) as unknown as HTMLElement,
      attach: () => undefined,
      detach: () => undefined,
      mount: vi.fn(tryMount),
      mountOptions: { ...t.options(), a11y: false },
      schedule: (fn) => (manual.on ? void frames.push(fn) : queueMicrotask(fn)),
    };
    const stage = new StageController(h.editor, deps);
    const stop = stage.start();
    await stage.loadPaint();
    stage.model.setViewport(800, 500, 1);
    await stage.idle();
    manual.on = true;
    const doc = h.project.activeDoc.value!;
    const patch = vi.spyOn(stage.host.player!.backend, "patchAtlas");
    const at = (x: number, y: number): StagePointer => {
      const v = stage.model.view.value;
      return { x: (v.panX + x * v.zoom + v.zoom / 2) / v.dpr, y: (v.panY + y * v.zoom + v.zoom / 2) / v.dpr, button: 0, shift: false, ctrl: false };
    };
    h.editor.setTool("pencil");
    const colors = ["r", "y", "g", "c"];
    h.editor.paint.color.value = "r";
    const before = doc.text();
    // Sprite pixel k of 121 (11 x 11), in reading order.
    const px = (k: number): StagePointer => at(10 + (k % 11), 42 + (((k / 11) | 0) % 11));
    // Eleven strokes of 41 frames, three samples a frame, each sweeping the ghost in reading order in another color: every frame
    // changes pixels. (A stroke keeps the color it started with, so a new color is a new stroke.)
    const STROKES = 11;
    const PER_STROKE = 41;
    const samples: number[] = [];
    const commits: number[] = [];
    patch.mockClear();
    for (let s = 0; s < STROKES; s++) {
      h.editor.paint.color.value = colors[s % colors.length]!;
      stage.pointerDown(px(0));
      for (let i = 0; i < PER_STROKE; i++) {
        const k = (i * 3) % 121;
        const t0 = performance.now();
        stage.pointerMove(px(k));
        stage.pointerMove(px(k + 1));
        stage.pointerMove(px(k + 2));
        for (const fn of frames.splice(0)) fn();
        if (s > 0 || i >= 5) samples.push(performance.now() - t0);
      }
      const c0 = performance.now();
      stage.pointerUp();
      commits.push(performance.now() - c0);
    }
    const FRAMES = STROKES * PER_STROKE;
    const perFrame = patch.mock.calls.length / FRAMES;
    const biggest = Math.max(...patch.mock.calls.map((c) => (c[2] as number) * (c[3] as number)));
    const commit = Math.max(...commits);
    console.log(
      `pencil stroke, editor JS per frame (3 samples + atlas patch + redraw): median ${median(samples).toFixed(2)} ms, p95 ${p95(samples).toFixed(2)} ms (budget ${STROKE_P95_BUDGET_MS} ms); atlas patches per frame ${perFrame.toFixed(2)}, largest ${biggest} texels; slowest commit on release ${commit.toFixed(2)} ms (budget ${COMMIT_BUDGET_MS} ms)`,
    );
    expect(doc.text()).not.toBe(before);
    expect(p95(samples)).toBeLessThanOrEqual(STROKE_P95_BUDGET_MS);
    // Only the touched texels: one patch a frame at most (plus the commit's), never more than the whole 12 x 12 sprite.
    // (The commit of each stroke writes its texels again, once: that is the `+ STROKES / FRAMES`.)
    expect(perFrame).toBeGreaterThan(0.5);
    expect(perFrame).toBeLessThanOrEqual(1 + STROKES / FRAMES);
    expect(biggest).toBeLessThanOrEqual(144);
    expect(commit).toBeLessThanOrEqual(COMMIT_BUDGET_MS);
    // One stroke, one undo step.
    expect(doc.history.depth).toBe(STROKES);
    for (let s = 0; s < STROKES; s++) doc.undo();
    expect(doc.text()).toBe(before);
    stop();
  });
});
