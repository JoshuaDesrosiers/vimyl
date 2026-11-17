/**
 * Benchmarks for `@griddle/core` (spec `engine-components`, requirements R7.1 and R7.3).
 *
 * Budget: a scene of 500 nodes x 4 components runs one frame of `update` dispatch in at most
 * 0.5 ms on desktop. `packages/core/src/dispatch-budget.test.ts` enforces the budget;
 * `packages/core/src/alloc.test.ts` enforces zero steady-state allocation. This file prints
 * the numbers (vitest reports mean, p99 and ops/s per case; one case is one `advance`, so
 * the mean is milliseconds per frame).
 *
 * Run with `pnpm bench`.
 */
import { bench, describe } from "vitest";
import { ComponentRegistry, loadScene } from "../packages/core/src/index";
import { buildDispatchScene } from "../packages/core/src/test-support";
import { parse } from "../packages/lang/src/index";

const dt = 1 / 60;

describe("dispatch: 500 nodes x 4 components (budget: <= 0.5 ms per frame)", () => {
  const worst = buildDispatchScene(500, 4, false);
  bench("every component implements update (2000 calls)", () => {
    worst.advance(dt);
  });

  const guarded = buildDispatchScene(500, 4, false);
  guarded.dev = true;
  bench("same, with the try/catch isolation of dev builds", () => {
    guarded.advance(dt);
  });

  const mixed = buildDispatchScene(500, 4, true);
  bench("mixed hooks (update, fixedUpdate, lateUpdate, none)", () => {
    mixed.advance(dt);
  });

  const idle = buildDispatchScene(500, 4, true);
  for (const n of idle.nodes) if (n !== null) for (const c of n.components) c.enabled = false;
  bench("all components disabled", () => {
    idle.advance(dt);
  });
});

const HUD = `griddle 1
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
machine Hud_Logic {
  initial idle
  state idle { play idle_float }
  state low { play idle_float  play low_blink }
  idle -> low when Player.hp < 25
  low -> idle when Player.hp >= 25
}
`;

describe("machines, timelines and bindings", () => {
  const { scene } = loadScene(parse(HUD).file, { registry: new ComponentRegistry(), dev: false });
  const data = scene.viewModels.get("Player")!.data;
  bench("one frame, data unchanged", () => {
    scene.advance(dt);
  });
  let n = 0;
  bench("one frame, hp toggles every frame (machine switches state, bindings recompute)", () => {
    data.hp = n++ % 2 === 0 ? 10 : 80;
    scene.advance(dt);
  });
});

describe("prefab pool", () => {
  const { scene } = loadScene(parse(`griddle 1\nartboard A 96x64 { group g }\nprefab P: p { }\n`).file, {
    registry: new ComponentRegistry(),
    dev: false,
  });
  const prefab = scene.prefabs.get("P")!;
  const options = { x: 1, y: 2 };
  bench("spawn + destroy + flush (pooled)", () => {
    prefab.spawn(options).destroy();
    scene.flushDestroy();
  });
});
