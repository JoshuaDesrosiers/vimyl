/**
 * Effects allocate nothing in steady state (R6.2): particles, flashes, trails, shake, follow, blink and the post stack.
 * The check watches V8's heap like the other packages' (`alloc-harness.ts`); it runs in the `perf` vitest project.
 */
import { describe, expect, it } from "vitest";
import { ALLOC_BUDGET_BYTES, measureAllocation } from "../../core/src/alloc-harness";
import { CameraShake } from "./camera-shake";
import { HitFlash } from "./hit-flash";
import { Lifetime } from "./lifetime";
import { ParticleBurst } from "./particle-burst";
import { loadFx, pixelsOf, PALETTE } from "./test-support";

const FRAMES = 5000;
const WARMUP = 20000;

const SCENE = `viewmodel Player { hp: number = 100 range 0..100 }
artboard A 96x64 bg=k {
  camera main {
    Camera { }
    CameraFollow { target: hero  deadzone: 6  bounds: [0, 0, 400, 64] }
    CameraShake { amplitude: 3  decay: 12 }
    Scanlines { strength: 0.2 }
    DitherVignette { }
    PaletteLock { }
    Outline { color: c }
  }
  rect floor at 0,54 size 400x10 fill=s
  group pool
  sprite hero: gem at 20,40 { HitFlash { frames: 6 }  ParticleBurst { count: 64  life: 0.5 } }
  sprite bobber: gem at 50,30 { SineMotion { speedX: 0 } }
  nineslice hp_bar: bar at 38,8 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100 { DamageTrail { hold: 100  rate: 200 } }
  }
}
prefab Spark: gem { Lifetime { seconds: 0.4  blinkLast: 0.2 }  SineMotion { }  HitFlash { } }
`;

describe("effects allocate nothing in steady state (R6.2)", () => {
  it("a whole frame with every effect running: advance, particles, flash, trail, shake, follow and the post stack, rendered", async () => {
    const s = loadFx(`griddle 1\n${PALETTE}${SCENE}`);
    const hero = s.scene.find("hero")!;
    const data = s.scene.viewModels.get("Player")!.data;
    const burst = hero.get(ParticleBurst)!;
    const flash = hero.get(HitFlash)!;
    const shake = s.scene.camera.get(CameraShake)!;
    let i = 0;
    const frame = (): void => {
      // Events every so often: they must not allocate either.
      if (i % 20 === 0) burst.play();
      if (i % 25 === 0) flash.play();
      if (i % 45 === 0) shake.kick();
      // (A view model write boxes a number inside `@griddle/core`; it is an event, so a few a second of play would be fine, but keep the check on fx.)
      if (i % 300 === 0) data.hp = (i / 300) % 2 === 0 ? 100 : 30;
      hero.x = 20 + ((i * 3) % 300);
      i++;
      s.scene.advance(1 / 60);
      s.renderer.render(s.backend, s.scene, s.fx.passes(), 1);
    };
    const m = await measureAllocation(frame, { warmup: WARMUP, frames: FRAMES });
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
    expect(s.scene.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  }, 120_000);

  it("500 live particles: stepping, drawing into the list and rendering allocate nothing", async () => {
    const s = loadFx(`griddle 1\n${PALETTE}artboard A 96x64 bg=k {\n  camera main { Camera { } }\n  sprite gem at 40,30 { ParticleBurst { count: 64  life: 100 } }\n}\n`);
    const burst = s.scene.find("gem")!.get(ParticleBurst)!;
    for (let i = 0; i < 8; i++) burst.play(); // 512 particles that outlive the run
    s.fx.pool.gravity.fill(0);
    s.fx.pool.vx.fill(0);
    s.fx.pool.vy.fill(0);
    expect(s.fx.pool.count).toBe(512);
    const m = await measureAllocation(
      () => {
        s.scene.advance(1 / 60);
        s.renderer.render(s.backend, s.scene, s.fx.passes(), 1);
      },
      { warmup: WARMUP, frames: FRAMES },
    );
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
  }, 120_000);

  it("pooled prefabs with Lifetime, SineMotion and HitFlash: spawn, blink, flash and recycle forever", async () => {
    const s = loadFx(`griddle 1\n${PALETTE}${SCENE}`);
    const spark = s.scene.prefabs.get("Spark")!;
    const options = { parent: s.scene.find("pool")!, x: 10, y: 20 };
    let i = 0;
    const m = await measureAllocation(
      () => {
        if (i % 6 === 0) {
          options.x = 10 + (i % 80);
          const n = spark.spawn(options);
          n.get(HitFlash)!.play();
        }
        i++;
        s.scene.advance(1 / 60);
        s.renderer.render(s.backend, s.scene, s.fx.passes(), 1);
      },
      { warmup: WARMUP, frames: FRAMES },
    );
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
    expect(s.scene.nodes.filter((n) => n !== null).length).toBeLessThan(30);
  }, 120_000);

  it("the harness would notice: a per-frame allocation in the same loop is caught", async () => {
    const s = loadFx(`griddle 1\n${PALETTE}artboard A 96x64 bg=k {\n  camera main { Camera { } }\n}\n`);
    const keep: object[] = [];
    const m = await measureAllocation(
      () => {
        s.scene.advance(1 / 60);
        keep.push({ n: keep.length });
        if (keep.length > 1000) keep.length = 0;
      },
      { warmup: WARMUP, frames: FRAMES },
    );
    expect(m.bytes > ALLOC_BUDGET_BYTES || m.gcs > 0).toBe(true);
  }, 120_000);
});

void Lifetime;
void pixelsOf;

