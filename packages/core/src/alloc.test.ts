/**
 * Zero steady-state allocation (R7.3, R4.2, quality bar).
 *
 * The check watches V8's heap: after a warm-up, thousands of frames must not grow the used
 * heap beyond the noise of the measuring call itself, and no garbage collection may run
 * during the window. `alloc-harness.ts` measures several windows and keeps the best, so a busy
 * machine cannot fail the test while a real per-frame allocation (present in every window) still does.
 * This file runs in the dedicated `perf` vitest project (see `vitest.workspace.ts`).
 */
import { describe, expect, it } from "vitest";
import { ALLOC_BUDGET_BYTES as BUDGET_BYTES, measureAllocation, measureAllocationRate, type AllocMeasure } from "./alloc-harness";
import { Component, ComponentRegistry, COLLISION, field, type PhysicsBody, type Prefab, type SpawnOptions } from "./index";
import { buildDispatchScene, loadSource, run } from "./test-support";

const FRAMES = 5000;
/** Frames before measuring, so the optimizing compiler has finished (its work shows up as heap growth). */
const WARMUP = 20000;

function measure(fn: () => void, warmup: number, frames: number): Promise<AllocMeasure> {
  return measureAllocation(fn, { warmup, frames });
}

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
    const m = await measureAllocation(
      () => {
        if (i % 90 === 0) fire();
        if (i % 90 === 45) data.hp = (i / 90) % 2 === 0.5 ? 10 : 80; // crosses the low threshold both ways
        i++;
        scene.advance(1 / 60);
      },
      { warmup: WARMUP, frames: FRAMES, budgetBytes: BUDGET_BYTES * 8 },
    );
    expect(m.gcs).toBe(0);
    // One fire and one data write per 90 frames: 2 events per 90 frames of the window.
    const events = Math.max(1, Math.floor(FRAMES / 90) * 2);
    expect(m.bytes / events).toBeLessThan(512);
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

/**
 * Resetting a pooled instance must allocate nothing however many scenes the process has made before.
 * It once cost one heap number per fractional field (16 B each) from the second scene on: the reset read
 * every field's current value to hand to `liveFromValue`, and a generic load of a double field boxes
 * a fresh number once the optimizing compiler no longer inlines the access (a JIT state that more scenes,
 * with more component shapes, bring about). The fields below cover each live type the reset handles.
 */
describe("a pooled prefab cycle allocates 0 bytes in every scene of a process (R4.2)", () => {
  class Body extends Component {
    @field() bounce = 0.4;
    @field() friction = 0.5;
    @field() density = 1;
    @field() offset = { x: 0.5, y: 1.25 };
    @field({ type: "list", of: "number" }) weights: number[] = [0.25, 1.5];
    @field({ type: "node" }) anchor = "";
    @field() label = "ball";
    @field() armed = true;
    awake(): void {
      this.armed = !this.armed;
    }
    onEnable(): void {
      this.label = "on";
    }
    onDisable(): void {
      this.label = "off";
    }
  }
  class Shape extends Component {
    @field() radius = 3.5;
    @field() skin = 0.125;
  }
  const PREFAB_SRC = `griddle 1
artboard A 96x64 { group pool  rect marker at 1,1 size 2x2 fill=k }
prefab Ball: ball {
  Body { bounce: 0.75  weights: [0.5, 2.5, 3.5]  anchor: marker }
  Shape { radius: 2.5 }
  sprite spark: spark at 1.5,2.5 { Shape { skin: 0.5 } }
}
`;

  /** Bytes per spawn and destroy cycle of one pooled prefab in a fresh scene (smallest of the collection-free windows). */
  async function cycleBytes(): Promise<number> {
    const registry = new ComponentRegistry();
    registry.registerModule({ Body, Shape });
    const { scene } = loadSource(PREFAB_SRC, registry);
    const ball = scene.prefabs.get("Ball")!;
    const options = { parent: scene.find("pool")!, x: 20, y: 0 };
    let last: ReturnType<typeof ball.spawn> | null = ball.spawn(options);
    scene.advance(1 / 60);
    let n = 0;
    const cycle = (): void => {
      if (last !== null) last.destroy();
      scene.flushDestroy();
      options.x = 10 + (n++ % 40);
      last = ball.spawn(options);
    };
    const m = await measureAllocationRate(cycle, { warmup: 50_000, frames: 100, windows: 600, clean: 8 });
    expect(m.clean, "no measurement window was free of garbage collections").toBeGreaterThan(0);
    expect(scene.diagnostics).toEqual([]);
    return m.perCall;
  }

  it("the first scene and the ones after several other scenes were created and run", async () => {
    const first = await cycleBytes();
    expect(first).toBeLessThan(1);
    // Other scenes with other component shapes and a lot of frames, which changes what the JIT knows.
    for (let i = 0; i < 4; i++) {
      run(buildDispatchScene(40, 4, true), 600);
      loadSource("griddle 1\nartboard B 8x8 { group g }\n", new ComponentRegistry());
    }
    for (let i = 0; i < 3; i++) expect(await cycleBytes(), `scene ${i + 2}`).toBeLessThan(1);
  }, 120_000);
});
