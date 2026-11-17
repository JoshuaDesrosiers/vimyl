/**
 * The accessibility runtime allocates nothing in steady state (quality bar: 0 allocations per frame).
 * Same V8-heap check as the other packages (`alloc-harness.ts`); runs in the `perf` vitest project.
 *
 * Covered: a frame of an idle scene with the mirror, the flash guard and the focus ring; a focused control whose ring is drawn
 * every frame (and whose color is chosen again twice a second); blink watching with refusals; activations and releases of
 * `NodeInputs`. Not covered, because the DOM itself allocates the strings it is given: a frame in which a mirrored value really
 * changes writes one attribute.
 */
import { describe, expect, it } from "vitest";
import { ALLOC_BUDGET_BYTES, measureAllocation } from "../../core/src/alloc-harness";
import { Accessible } from "./accessible";
import { loadA11y, type FakeElement } from "./test-support";

const FRAMES = 5000;
const WARMUP = 20000;

const BODY = `artboard A 96x64 bg=k {
  camera main { Camera { }  Scanlines { strength: 0.2 } }
  sprite gem at 10,10 { Accessible { role: img  label: "Gem" } }
  nineslice hp_bar: bar at 38,32 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100 { Accessible { role: progressbar  label: "Health" } }
  }
  text score at 28,43 color=c bind "SCORE {Player.score}" { Accessible { role: text  announce: polite } }
  rect jump_btn at 4,50 size 20x10 fill=s { Accessible { role: button  label: "Jump" } }
  rect sound_box at 30,50 size 8x8 fill=w { Accessible { role: checkbox  label: "Sound" } }
  sprite blinker: gem at 60,10
}`;

describe("accessibility allocates nothing in steady state", () => {
  it("an idle frame: advance, flash guard scan, mirror update, render through the ring backend", async () => {
    const t = loadA11y(BODY);
    const frame = (): void => {
      t.scene.advance(1 / 60);
      t.a11y.update();
      t.renderer.render(t.a11y.backend, t.scene, t.fx.passes(), 1);
    };
    const m = await measureAllocation(frame, { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
    expect(t.scene.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  }, 120_000);

  it("a focused control: the ring is built and drawn every frame, its color chosen again twice a second", async () => {
    const t = loadA11y(BODY);
    t.advance(2);
    (t.a11y.mirror.elementOf(t.scene.find("jump_btn")!) as FakeElement).focus();
    const frame = (): void => {
      t.scene.advance(1 / 60);
      t.a11y.update();
      t.renderer.render(t.a11y.backend, t.scene, t.fx.passes(), 1);
    };
    const m = await measureAllocation(frame, { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
    expect(t.a11y.ring.list.count).toBe(4);
    expect(t.a11y.ring.picks).toBeGreaterThan(100);
  }, 120_000);

  it("a node that strobes: the watcher refuses the extra hides without allocating", async () => {
    const t = loadA11y(BODY);
    const blinker = t.scene.find("blinker")!;
    let i = 0;
    const frame = (): void => {
      blinker.visible = (i++ & 2) === 0;
      t.scene.advance(1 / 60);
      t.a11y.update();
    };
    const m = await measureAllocation(frame, { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
    expect(t.a11y.blink.refused).toBeGreaterThan(1000);
  }, 120_000);

  it("pointer-style activations and their release", async () => {
    const t = loadA11y(BODY);
    t.advance(2);
    const slot = t.scene.find("jump_btn")!.slot;
    const inputs = t.a11y.inputs;
    let i = 0;
    const frame = (): void => {
      if (i++ % 7 === 0) inputs.activate(slot, t.scene.time.frame);
      if (i % 11 === 0) inputs.enter(slot);
      if (i % 13 === 0) inputs.leave(slot);
      t.scene.advance(1 / 60);
      t.a11y.update();
    };
    const m = await measureAllocation(frame, { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
  }, 120_000);

  it("the mirrored component fields are read, not copied: changing a field is picked up with no per-frame cost", async () => {
    const t = loadA11y(BODY);
    t.advance(2);
    const c = t.scene.find("hp_fill")!.get(Accessible)!;
    const frame = (): void => {
      c.valueMax = 100;
      t.scene.advance(1 / 60);
      t.a11y.update();
    };
    const m = await measureAllocation(frame, { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
  }, 120_000);
});
