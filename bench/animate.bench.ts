/**
 * Benchmarks for Animate mode's model (spec `editor-animate`; `quality-bar.md`: editor input-to-paint <= 16 ms).
 *
 * The timeline is 100 tracks of 1000 frames with a key every 4 frames, the size the grid is virtualized for. Budgets per interaction:
 *
 * - sample every track at one frame (the pose of a scrub, as data): <= 0.2 ms;
 * - one key edit through `applyOps` (`setKey`): <= 1 ms;
 * - moving a hundred keys: <= 2 ms;
 * - painting the visible part of the key grid (recording context): <= 1 ms;
 * - validating a condition as the user types (parse only): <= 0.2 ms; against the whole file: <= 5 ms;
 * - the geometry of a graph of 40 states: <= 2 ms.
 *
 * The 16 ms scrub of the whole path (playhead, pose on the runtime's scene, redraw) is held by
 * `apps/editor/src/animate/animate-budget.test.ts`. Run with `pnpm bench`.
 */
import { bench, describe } from "vitest";
import { BUILTIN_SCHEMAS, ZERO_SPAN, createRegistry, parse, type FileNode, type MachineNode, type TimelineNode, type TimelineTrackNode } from "../packages/lang/src/index";
import { paintGrid, type DrawCtx } from "../apps/editor/src/animate/grid-draw";
import { checkTrigger, parseCondition } from "../apps/editor/src/animate/condition";
import { completeLayout, edgesOf } from "../apps/editor/src/animate/machine-model";
import { moveKeys, valueAt, type KeyRef } from "../apps/editor/src/animate/timeline-model";
import { applyOps } from "../apps/editor/src/model/ops";
import "../apps/editor/src/animate/timeline-ops";

const registry = createRegistry(BUILTIN_SCHEMAS);
const TRACKS = 100;
const FRAMES = 1000;

const tracks: TimelineTrackNode[] = Array.from({ length: TRACKS }, (_, i) => ({
  kind: "track",
  node: `n${i}`,
  prop: "x",
  keys: Array.from({ length: FRAMES / 4 }, (_, k) => ({ kind: "key" as const, frame: k * 4, value: { t: "num" as const, v: (k + i) % 90 }, span: ZERO_SPAN })),
  span: ZERO_SPAN,
  comments: [],
}));
const tl: TimelineNode = { kind: "timeline", name: "big", frames: FRAMES, fps: 30, loop: true, tracks, span: ZERO_SPAN, comments: [], trailingComments: [] };
const file: FileNode = { kind: "file", version: 1, versionSpan: ZERO_SPAN, headerComments: [], decls: [tl], trailingComments: [] };

const refs: KeyRef[] = Array.from({ length: 100 }, (_, i) => ({ track: i % TRACKS, frame: ((i * 4) % (FRAMES - 8)) + 0 })).map((r) => ({ track: r.track, frame: r.frame - (r.frame % 4) }));
const ctx: DrawCtx = { fillStyle: "#fff", globalAlpha: 1, fillRect: () => undefined, clearRect: () => undefined };

const full = parse(`griddle 1\nviewmodel Player {\n  hp: number = 72 range 0..100\n  isHurt: trigger\n}\nartboard A 16x16 {\n  rect r at 0,0 size 2x2 fill=w\n}\nmachine M {\n  initial a\n  state a { }\n  state b { }\n  a -> b when Player.hp < 25\n}\n`).file;

const states = Array.from({ length: 40 }, (_, i) => `s${i}`);
const bigMachine = parse(`griddle 1\nmachine M {\n  initial s0\n${states.map((s) => `  state ${s} { }`).join("\n")}\n${states.map((s, i) => `  ${s} -> s${(i + 1) % 40} after end\n  ${s} -> s${(i * 7 + 3) % 40} after 100ms`).join("\n")}\n}\n`).file.decls.find((d): d is MachineNode => d.kind === "machine")!;

let frame = 0;
let step = 0;
const cond = parseCondition("Player.hp < 50").expr!;

describe("timeline editing (100 tracks x 1000 frames)", () => {
  bench("sample every track at one frame (budget <= 0.2 ms)", () => {
    frame = (frame + 37) % FRAMES;
    for (let i = 0; i < tracks.length; i++) if (valueAt(tracks[i]!, frame) === null && frame > 4) throw new Error("no value");
  });
  bench("setKey through applyOps (budget <= 1 ms)", () => {
    step++;
    const r = applyOps(file, [{ t: "setKey", timeline: "big", node: "n40", prop: "x", frame: step % FRAMES, value: { t: "num", v: step % 90 } }], { registry });
    if (r === null && step % FRAMES !== 0 && (step % FRAMES) % 4 !== 0) throw new Error("op failed");
  });
  bench("move 100 keys (budget <= 2 ms)", () => {
    step++;
    moveKeys(tl, refs, (step % 3) + 1);
  });
  bench("paint the visible grid (budget <= 1 ms)", () => {
    step++;
    paintGrid(ctx, 1, { scrollX: 14 * 300 + (step % 40), scrollY: 24 * 30, width: 900, height: 220 }, { timeline: tl, selected: new Set(), drag: null });
  });
});

describe("state machine editing", () => {
  bench("parse a condition as it is typed (budget <= 0.2 ms)", () => {
    parseCondition("Player.hp < 25 and not Player.isHurt");
  });
  bench("check a condition against the whole file (budget <= 5 ms)", () => {
    checkTrigger(full, registry, "M", 0, { kind: "when", expr: cond });
  });
  bench("geometry of a graph of 40 states, 80 edges (budget <= 2 ms)", () => {
    edgesOf(bigMachine, completeLayout(bigMachine));
  });
});