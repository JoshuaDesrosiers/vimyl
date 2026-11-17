/**
 * Zero steady-state allocation (R7.3, R4.2, quality bar).
 *
 * The check watches V8's heap: after a warm-up, thousands of frames must not grow the used
 * heap beyond the noise of the measuring call itself, and no garbage collection may run
 * during the window (a collector run means something allocated). `process.memoryUsage()`
 * is avoided because it allocates more than `v8.getHeapStatistics()`.
 */
import { PerformanceObserver } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";
import { describe, expect, it } from "vitest";
import { Component, ComponentRegistry, COLLISION, field, type PhysicsBody, type Prefab, type SpawnOptions } from "./index";
import { buildDispatchScene, loadSource, run } from "./test-support";

/** 	akeRecords exists on Node's PerformanceObserver but is missing from the typings. */
function takeRecords(observer: PerformanceObserver): number {
  return (observer as unknown as { takeRecords(): unknown[] }).takeRecords().length;
}

interface Measure {
  bytes: number;
  gcs: number;
}

/** Runs `fn` once as warm-up and `frames` times measured. Returns heap growth and GC count. */
async function measure(fn: () => void, warmup: number, frames: number): Promise<Measure> {
  let gcs = 0;
  const observer = new PerformanceObserver((list) => {
    gcs += list.getEntries().length;
  });
  observer.observe({ entryTypes: ["gc"] });
  for (let i = 0; i < warmup; i++) fn();
  await new Promise((r) => setTimeout(r, 20));
  gcs = 0;
  takeRecords(observer);
  // Calibrate: what does taking two readings back to back cost?
  const c0 = getHeapStatistics().used_heap_size;
  const c1 = getHeapStatistics().used_heap_size;
  const noise = c1 - c0;
  const before = getHeapStatistics().used_heap_size;
  for (let i = 0; i < frames; i++) fn();
  const after = getHeapStatistics().used_heap_size;
  await new Promise((r) => setTimeout(r, 20));
  gcs += takeRecords(observer);
  observer.disconnect();
  return { bytes: after - before - Math.max(0, noise), gcs };
}

/** More than this many bytes over thousands of frames is a per-frame allocation. */
const BUDGET_BYTES = 8 * 1024;
const FRAMES = 5000;
/** Frames before measuring, so the optimizing compiler has finished (its work shows up as heap growth). */
const WARMUP = 20000;

describe("steady-state frames allocate nothing (R7.3)", () => {
  it("500 nodes x 4 components, update + fixedUpdate + lateUpdate", async () => {
    const scene = buildDispatchScene(500, 4, true);
    const m = await measure(() => scene.advance(1 / 60), WARMUP, FRAMES);
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES);
  });

  it("500 nodes x 4 components, all implementing update, with isolation on", async () => {
    const scene = buildDispatchScene(500, 4, false);
    scene.dev = true;
    const m = await measure(() => scene.advance(1 / 60), WARMUP, FRAMES);
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES);
  });

  const SRC = `griddle 1
viewmodel Player { hp: number = 72 range 0..100  score: number = 0  name: text = "BOO!"  isHurt: trigger }
artboard A 96x64 {
  sprite ghost at 10,42
  sprite moon at 6,6
  text message at 28,20 "start" color=y bind Player.name
  progress hp_fill: fill bind Player.hp / 100
  text score at 28,43 color=c bind "SCORE {Player.score}"
}
timeline idle_float 16f fps=8 loop { ghost.frame 0:0 4:1 8:0 12:1  moon.y 0:0 8:1 }
timeline low_blink 6f fps=8 loop { hp_fill.sprite 0:fill_low  hp_fill.visible 0:1 3:0 }
timeline hurt_flash 8f fps=12 { message.text 0:"OUCH!"  message.color 0:r 3:w 6:r }
machine Hud_Logic {
  initial idle
  state idle { play idle_float }
  state low { play idle_float  play low_blink }
  state hurt { play hurt_flash }
  * -> hurt on Player.isHurt
  idle -> low when Player.hp < 25
  low -> idle when Player.hp >= 25
  hurt -> idle after end
}
`;

  it("machines, looping timelines and bindings with unchanged data", async () => {
    const { scene } = loadSource(SRC, new ComponentRegistry());
    const m = await measure(() => scene.advance(1 / 60), WARMUP, FRAMES);
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES);
  });

  it("data changes and machine transitions cost a few boxed numbers per event, never per frame", async () => {
    const { scene } = loadSource(SRC, new ComponentRegistry());
    const data = scene.viewModels.get("Player")!.data;
    const fire = data.isHurt as () => void;
    let i = 0;
    let events = 0;
    const m = await measure(
      () => {
        if (i % 90 === 0) {
          fire();
          events++;
        }
        if (i % 90 === 45) {
          data.hp = (i / 90) % 2 === 0.5 ? 10 : 80; // crosses the low threshold both ways
          events++;
        }
        i++;
        scene.advance(1 / 60);
      },
      WARMUP,
      FRAMES,
    );
    expect(m.gcs).toBe(0);
    expect(m.bytes / Math.max(1, events)).toBeLessThan(512);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES * 8);
  });
  class Gem extends Component {
    @field() score = 10;
    onCollisionEnter(): void {
      this.node.destroy();
    }
  }
  class Dropper extends Component {
    @field({ type: "prefab" }) gem!: Prefab;
    options: SpawnOptions = { x: 0, y: 0 };
    update(): void {
      this.options.x = this.node.x;
      this.options.parent = this.node;
      this.gem.spawn(this.options);
    }
  }

  it("spawn and destroy cycles of a pooled prefab (R4.2)", async () => {
    const registry = new ComponentRegistry();
    registry.registerModule({ Gem, Dropper });
    const { scene } = loadSource(
      `griddle 1
artboard A 96x64 { group spawner { Dropper { } } }
prefab Gem: gem {
  Gem { }
  sprite spark: spark at 1,1 { }
}
`,
      registry,
    );
    const gem = scene.prefabs.get("Gem")!;
    const body: PhysicsBody = { velocity: { x: 0, y: 0 }, grounded: false, applyImpulse() {} };
    const other = scene.find("spawner")!;
    // Every frame spawns one gem; every frame the previous gem is destroyed by a collision.
    let last: ReturnType<typeof gem.spawn> | null = null;
    scene.physics = {
      step: () => {
        if (last !== null) scene.pushCollision(COLLISION.enter, last, other, body, 0, 0);
      },
    };
    const dropper = other.get(Dropper)!;
    const m = await measure(
      () => {
        scene.advance(1 / 60);
        last = dropper.node.children[dropper.node.children.length - 1] ?? null;
      },
      WARMUP,
      FRAMES,
    );
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES);
    // The pool settled at a handful of nodes; nothing leaked.
    expect(scene.nodes.filter((n) => n !== null).length).toBeLessThan(20);
  });

  it("input sampling, collision delivery and field reads", async () => {
    const scene = buildDispatchScene(50, 4, true);
    scene.input.keyDown("ArrowRight");
    const body: PhysicsBody = { velocity: { x: 0, y: 0 }, grounded: false, applyImpulse() {} };
    const a = scene.find("n0") ?? scene.root.children[0]!;
    const b = scene.root.children[1]!;
    scene.physics = { step: () => scene.pushCollision(COLLISION.enter, a, b, body, 0, -1) };
    const m = await measure(() => scene.advance(1 / 60), WARMUP, FRAMES);
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES);
  });

  it("the harness detects a per-frame allocation", async () => {
    const keep: object[] = [];
    let n = 0;
    const m = await measure(
      () => {
        keep.push({ n: n++ });
        if (keep.length > 1000) keep.length = 0;
      },
      WARMUP,
      FRAMES,
    );
    expect(m.bytes > BUDGET_BYTES || m.gcs > 0).toBe(true);
  });
});

void run;
