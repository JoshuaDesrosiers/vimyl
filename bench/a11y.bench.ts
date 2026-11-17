/**
 * Benchmarks for `@griddle/a11y` (spec `a11y-runtime`).
 *
 * Budget: the accessibility work of a frame (flash-guard scan and mirror sync of 50 mirrored nodes, nothing changed) is at most
 * 0.1 ms on desktop, and it allocates nothing. `packages/a11y/src/a11y-budget.test.ts` enforces the time and
 * `packages/a11y/src/alloc.test.ts` the allocation rule; this file prints the numbers (one case is one frame, so the mean is
 * milliseconds per frame). The DOM is a fake that counts writes, so the numbers are Griddle's own code.
 *
 * Run with `pnpm bench`.
 */
import { bench, describe } from "vitest";
import { FocusRing } from "../packages/a11y/src/focus-ring";
import { NodeRects } from "../packages/a11y/src/rect";
import { budgetBody, loadA11y, type FakeElement } from "../packages/a11y/src/test-support";
import { highContrastPreset } from "../packages/a11y/src/high-contrast";

const dt = 1 / 60;

function scene() {
  const t = loadA11y(budgetBody());
  t.advance(3);
  return t;
}

describe("one frame with 50 mirrored nodes (budget: a11y.update() <= 0.1 ms)", () => {
  const idle = scene();
  bench("scene.advance only", () => idle.scene.advance(dt));
  bench("advance + a11y.update(), nothing changed", () => {
    idle.scene.advance(dt);
    idle.a11y.update();
  });

  const moving = scene();
  const nodes = Array.from({ length: 50 }, (_, i) => moving.scene.find(`n${i}`)!);
  let k = 0;
  bench("advance + a11y.update(), every node moved (50 elements re-placed)", () => {
    const d = k++ & 1 ? 1 : -1;
    for (const n of nodes) n.x += d;
    moving.scene.advance(dt);
    moving.a11y.update();
  });

  const focused = scene();
  (focused.a11y.mirror.elementOf(focused.scene.find("n45")!) as FakeElement).focus();
  bench("advance + a11y.update() + render through the focus ring backend", () => {
    focused.scene.advance(dt);
    focused.a11y.update();
    focused.renderer.render(focused.a11y.backend, focused.scene, focused.fx.passes(), 1);
  });
});

describe("pieces", () => {
  const t = scene();
  const rects = new NodeRects(t.scene, t.assets);
  const out = new Int32Array(4);
  const node = t.scene.find("n7")!;
  bench("NodeRects.rectOf", () => void rects.rectOf(node, out));
  const ring = new FocusRing({ scene: t.scene, assets: t.assets, rects, inputs: t.a11y.inputs });
  const px = new Uint32Array(96 * 64);
  t.a11y.inputs.focus(node.slot, true);
  bench("FocusRing.prepare (color re-chosen: border scan, 255 candidates)", () => {
    ring.invalidate();
    ring.prepare(96, 64, (o) => o.set(px));
  });
  bench("FocusRing.prepare (steady: four quads)", () => void ring.prepare(96, 64, (o) => o.set(px)));
  bench("highContrastPreset (one palette, generated)", () => void highContrastPreset(t.assets));
});
