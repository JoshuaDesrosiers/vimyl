/**
 * The player allocates nothing in steady state (quality bar: 0 allocations per frame). Same V8-heap check as the other
 * packages (`alloc-harness.ts`); runs in the `perf` vitest project.
 *
 * A frame here is the real thing: the scheduled loop callback runs `scene.advance`, `a11y.update()` and the render through the
 * focus-ring backend, with data written from outside the way a page does. What is not covered, because the platform allocates
 * what it is given: the timestamp `requestAnimationFrame` passes, and DOM writes for a mirrored value that really changed.
 */
import { describe, expect, it } from "vitest";
import { ALLOC_BUDGET_BYTES, measureAllocation } from "../../core/src/alloc-harness";
import { tryMount, type MountOptions, type Player } from "./player";
import { testPage, type TestPage } from "./test-support";

/** A whole number of milliseconds, so the timestamp the driver hands over is a small integer and costs no heap number (the browser's `requestAnimationFrame` timestamp is its own allocation). 17 ms is a 60 Hz frame to the loop. */
const FRAME_MS = 17;
const FRAMES = 5000;
const WARMUP = 20000;

const SOURCE = `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
  r #ff0000
}
viewmodel Hud {
  hp: number = 72 range 0..100
  score: number = 0
  hurt: trigger
}
artboard A 96x64 bg=k label="Alloc" {
  camera main { Camera { }  Scanlines { strength: 0.2 } }
  rect start_btn at 4,40 size 30x12 fill=w { Accessible { role: button  label: "Start" } }
  nineslice hp_bar: bar at 38,32 size 52x6 {
    progress hp_fill: fill bind Hud.hp / 100 { Accessible { role: progressbar  label: "Health" }  DamageTrail { } }
  }
  text score at 28,43 "SCORE" color=w
  sprite gem at 10,10 { SineMotion { } }
}
sprite gem 4x4 palette=p {
  kwwk
  wrrw
  wrrw
  kwwk
}
sprite bar 4x4 palette=p {
  kkkk
  kwwk
  kwwk
  kkkk
}
sprite fill 2x2 palette=p {
  ww
  ww
}
nineslice bar { top 1 right 1 bottom 1 left 1 }
timeline pulse 8f fps=8 loop {
  gem.frame 0:0
  start_btn.x 0:4  4:6
}
machine Logic {
  initial idle
  state idle { }
  state glow { play pulse }
  *    -> glow when start_btn.hovered or Hud.hp < 25
  glow -> idle when not start_btn.hovered and Hud.hp >= 25
}
`;

async function start(extra: MountOptions = {}): Promise<{ t: TestPage; player: Player }> {
  const t = testPage({ webgl2: false });
  const r = await tryMount(t.container.element, SOURCE, t.options({ autoplay: true, ...extra }));
  if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("\n"));
  // The 2D context records every draw for the render tests; a measurement must not count the recording.
  t.canvases[0]!.ctx2d!.recording = false;
  return { t, player: r.player };
}

describe("the player allocates nothing in steady state", () => {
  it("an idle frame through the real loop: advance, a11y update, render with post passes", async () => {
    const { t, player } = await start();
    expect(player.scene.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const m = await measureAllocation(() => void t.loop.frame(FRAME_MS), { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
    expect(player.scene.time.frame).toBeGreaterThan(WARMUP);
    player.destroy();
  }, 120_000);

  it("a page that writes view model values every frame (the React / web component path): clamping, bindings, the damage trail", async () => {
    const { t, player } = await start();
    const hud = player.data("Hud") as { hp: number; score: number };
    let i = 0;
    const frame = (): void => {
      hud.hp = 30 + (i++ % 50);
      hud.score = (i >> 3) & 255;
      t.loop.frame(FRAME_MS);
    };
    const m = await measureAllocation(frame, { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
    player.destroy();
  }, 120_000);

  it("firing a trigger and a machine that reads hover and a view model every frame", async () => {
    const { t, player } = await start();
    const slot = player.scene.find("start_btn")!.slot;
    const nodeInputs = player.scene.nodeInputs as unknown as { enter(s: number): void; leave(s: number): void };
    let i = 0;
    const frame = (): void => {
      if (i % 9 === 0) nodeInputs.enter(slot);
      if (i % 9 === 4) nodeInputs.leave(slot);
      if (i++ % 5 === 0) player.fire("Hud.hurt");
      t.loop.frame(FRAME_MS);
    };
    const m = await measureAllocation(frame, { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
    player.destroy();
  }, 120_000);

  it("a paused player does nothing: no frame is scheduled", async () => {
    const { t, player } = await start();
    player.pause();
    expect(t.loop.scheduled).toBe(false);
    player.destroy();
  });
});
