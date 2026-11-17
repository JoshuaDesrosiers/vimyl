/**
 * Time budgets of Animate mode (spec `editor-animate`, R4). The browser measures the whole path in `e2e/editor/animate.spec.ts`;
 * this test measures the editor's own JavaScript on every machine:
 *
 * - **Scrubbing** a timeline of 50 tracks and 1000 frames: moving the playhead (the signal, the pose written to every track, the
 *   redraw of the paused scene) costs at most 4 ms at p95, so most of the 16 ms frame is left to the browser (R4.1).
 * - **Painting the key grid** of 100 tracks and 1000 frames fills only what is visible: a bounded number of rectangles, however long
 *   the timeline is (R1.8), within 4 ms at p95.
 * - **Graph rendering**: the geometry of a machine of 40 states is worked out in 4 ms (R4.2).
 */
import { describe, expect, it, vi } from "vitest";
import { tryMount } from "@griddle/runtime";
import { TestContainer, testPage } from "../../../../packages/runtime/src/test-support";
import { hudEditor } from "../test-editor";
import { Project } from "../model/project";
import { StageController, type ControllerDeps } from "../stage/stage-controller";
import { type DrawCtx, paintGrid } from "./grid-draw";
import { completeLayout, edgesOf } from "./machine-model";
import { ManualClock } from "./test-clock";
import { TimelineController } from "./timeline-controller";
import { parse, type MachineNode, type TimelineNode } from "@griddle/lang";

const P95_BUDGET_MS = 4;
const TRACKS = 50;
const FRAMES = 1000;

/** An artboard of `TRACKS` rects and a timeline that animates the x of each one with a key every 10 frames. */
function bigSource(): string {
  const rows = ["griddle 1", "", "palette p {", "  .  transparent", "  k  #1a1c2c", "  w  #f4f4f4", "}", "", "artboard Big 128x64 bg=k {"];
  for (let i = 0; i < TRACKS; i++) rows.push(`  rect n${i} at ${i},${i % 60} size 3x3 fill=w`);
  rows.push("}", "", `timeline big ${FRAMES}f fps=30 loop {`);
  for (let i = 0; i < TRACKS; i++) {
    const keys: string[] = [];
    for (let f = 0; f < FRAMES; f += 10) keys.push(`${f}:${(f / 10 + i) % 100}`);
    rows.push(`  n${i}.x ${keys.join("  ")}`);
  }
  rows.push("}", "");
  return rows.join("\n");
}

const p95 = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)]!;
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

describe("animate budgets", () => {
  it(`scrubbing ${TRACKS} tracks of ${FRAMES} frames costs at most ${P95_BUDGET_MS} ms at p95, and the pose is right`, async () => {
    const project = Project.fromFiles("big", new Map([["big.grd", bigSource()]]));
    const h = hudEditor(project);
    const t = testPage({ webgl2: false });
    const deps: ControllerDeps = {
      createSurface: () => new TestContainer(t.doc, 480, 320) as unknown as HTMLElement,
      attach: () => undefined,
      detach: () => undefined,
      mount: vi.fn(tryMount),
      mountOptions: { ...t.options(), a11y: false },
      schedule: (fn) => queueMicrotask(fn),
    };
    const stage = new StageController(h.editor, deps);
    const stopStage = stage.start();
    h.editor.stage.value = stage;
    stage.model.setViewport(800, 500, 1);
    await stage.idle();
    h.editor.layout.mode.value = "animate";
    const ctl = new TimelineController(h.editor, new ManualClock());
    const stop = ctl.start();
    expect(ctl.active.value!.tracks).toHaveLength(TRACKS);
    const scene = stage.host.player!.scene;
    const samples: number[] = [];
    // A scrub back and forth over the whole timeline, then a sweep, so the frame changes every time.
    for (let i = 0; i < 400; i++) {
      const f = (i * 37) % FRAMES;
      const t0 = performance.now();
      ctl.scrub(f);
      if (i >= 40) samples.push(performance.now() - t0);
    }
    // The pose is the held key of every track: n7.x at frame 503 holds the key of frame 500 = (50 + 7) % 100.
    ctl.scrub(503);
    expect(scene.find("n7")!.x).toBe(57);
    ctl.scrub(0);
    expect(scene.find("n7")!.x).toBe(7);
    console.log(`scrub, ${TRACKS} tracks: median ${median(samples).toFixed(2)} ms, p95 ${p95(samples).toFixed(2)} ms (budget ${P95_BUDGET_MS} ms)`);
    expect(p95(samples)).toBeLessThanOrEqual(P95_BUDGET_MS);
    stop();
    await stage.idle();
    stopStage();
  }, 60_000);

  it(`painting the grid of 100 tracks x ${FRAMES} frames fills only what is visible, within ${P95_BUDGET_MS} ms at p95`, () => {
    const { file } = parse(bigSource());
    const base = file.decls.find((d): d is TimelineNode => d.kind === "timeline")!;
    const tl: TimelineNode = { ...base, tracks: [...base.tracks, ...base.tracks].map((tr, i) => ({ ...tr, node: `n${i}` })) };
    expect(tl.tracks).toHaveLength(100);
    let fills = 0;
    const ctx: DrawCtx = {
      fillStyle: "#fff",
      globalAlpha: 1,
      fillRect: () => void fills++,
      clearRect: () => undefined,
    };
    const view = { scrollX: 14 * 400, scrollY: 24 * 40, width: 900, height: 200 };
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      fills = 0;
      const t0 = performance.now();
      paintGrid(ctx, 1, { ...view, scrollX: view.scrollX + (i % 20) * 14 }, { timeline: tl, selected: new Set(), drag: null });
      if (i >= 20) times.push(performance.now() - t0);
    }
    // 9 rows x 65 frames: a few thousand fills at most, whatever the timeline's size.
    expect(fills).toBeLessThan(9 * 66 * 12 + 400);
    console.log(`grid paint, 100 tracks x ${FRAMES} frames, ${fills} fills: median ${median(times).toFixed(2)} ms, p95 ${p95(times).toFixed(2)} ms (budget ${P95_BUDGET_MS} ms)`);
    expect(p95(times)).toBeLessThanOrEqual(P95_BUDGET_MS);
  });

  it(`routing the edges of a machine of 40 states takes at most ${P95_BUDGET_MS} ms at p95`, () => {
    const states = Array.from({ length: 40 }, (_, i) => `s${i}`);
    const src = `griddle 1\nmachine M {\n  initial s0\n${states.map((s) => `  state ${s} { }`).join("\n")}\n${states.map((s, i) => `  ${s} -> s${(i + 1) % 40} after end\n  ${s} -> s${(i * 7 + 3) % 40} after 100ms`).join("\n")}\n}\n`;
    const m = parse(src).file.decls.find((d): d is MachineNode => d.kind === "machine")!;
    expect(parse(src).diagnostics.map((d) => d.message)).toEqual([]);
    expect(m.states).toHaveLength(40);
    const times: number[] = [];
    let edges = 0;
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      edges = edgesOf(m, completeLayout(m)).length;
      if (i >= 10) times.push(performance.now() - t0);
    }
    expect(edges).toBeGreaterThan(80);
    console.log(`graph geometry, 40 states, ${edges} edges: median ${median(times).toFixed(2)} ms, p95 ${p95(times).toFixed(2)} ms (budget ${P95_BUDGET_MS} ms)`);
    expect(p95(times)).toBeLessThanOrEqual(P95_BUDGET_MS);
  });
});