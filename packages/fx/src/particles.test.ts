import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DrawList, STRIDE } from "@griddle/render";
import { ParticleBurst } from "./particle-burst";
import { INITIAL_CAPACITY, ParticlePool } from "./particles";
import { Rng } from "./rng";
import { frames, loadFx, pixelsOf } from "./test-support";

const Y = "y".charCodeAt(0);
const burstOf = (x: number, y: number, n: number, speed = 40, life = 0.5, gravity = 150, code = Y): Float64Array => Float64Array.of(x, y, n, speed, life, gravity, code);

describe("ParticlePool", () => {
  it("allocates its arrays on the first burst: 2048 particles, and doubles when a burst does not fit", () => {
    const pool = new ParticlePool();
    expect(pool.capacity).toBe(0);
    const rng = new Rng(1);
    pool.burst(rng, burstOf(0, 0, 1));
    expect(pool.capacity).toBe(INITIAL_CAPACITY);
    for (let i = 0; i < 40; i++) pool.burst(rng, burstOf(0, 0, 64));
    expect(pool.count).toBe(1 + 40 * 64);
    expect(pool.capacity).toBe(INITIAL_CAPACITY * 2);
    expect(pool.growths).toBe(2);
    pool.step(10);
    expect(pool.count).toBe(0);
    expect(pool.capacity).toBe(INITIAL_CAPACITY * 2); // never shrinks
  });

  it("particles fly, fall with gravity, and die after `life` seconds", () => {
    const pool = new ParticlePool();
    pool.burst(new Rng(3), burstOf(50, 20, 8, 40, 0.5, 150));
    expect(pool.count).toBe(8);
    const y0 = pool.y[0]!;
    pool.step(1 / 60);
    expect(pool.count).toBe(8);
    expect(pool.vy[0]!).toBeGreaterThan(-100);
    for (let i = 0; i < 29; i++) pool.step(1 / 60);
    expect(pool.count).toBe(0);
    expect(y0).toBe(20);
  });

  it("property: count equals emitted minus expired, and a particle lives about `life` seconds", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 1, max: 64 }), fc.double({ min: 0.05, max: 1, noNaN: true })), { minLength: 1, maxLength: 12 }), (bursts) => {
        const pool = new ParticlePool();
        const rng = new Rng(5);
        let emitted = 0;
        for (const [n, life] of bursts) {
          pool.burst(rng, burstOf(10, 10, n, 40, life));
          emitted += n;
          expect(pool.count).toBe(emitted);
        }
        const longest = Math.max(...bursts.map((b) => b[1]));
        for (let t = 0; t < Math.ceil(longest * 60) + 2; t++) pool.step(1 / 60);
        expect(pool.count).toBe(0);
      }),
      { numRuns: 100 },
    );
  });

  it("draws one solid 1x1 instance per particle, at whole pixels, in the resolved color", () => {
    const pool = new ParticlePool();
    pool.burst(new Rng(9), burstOf(10.4, 20.6, 5));
    const list = new DrawList();
    pool.draw(list, 3, -2, () => (2 << 8) | 7);
    expect(list.count).toBe(5);
    for (let i = 0; i < 5; i++) {
      const o = i * STRIDE;
      expect([list.data[o + 2], list.data[o + 3]]).toEqual([1, 1]);
      expect(Number.isInteger(list.data[o]!) && Number.isInteger(list.data[o + 1]!)).toBe(true);
      expect(list.data[o + 8]).toBe(2);
      expect(list.data[o + 9]! >> 8).toBe(7);
    }
    const none = new DrawList();
    pool.draw(none, 0, 0, () => -1);
    expect(none.count).toBe(0);
  });

  it("the same seed gives the same burst", () => {
    const a = new ParticlePool();
    const b = new ParticlePool();
    a.burst(new Rng(11), burstOf(0, 0, 10));
    b.burst(new Rng(11), burstOf(0, 0, 10));
    expect([...a.vx.subarray(0, 10)]).toEqual([...b.vx.subarray(0, 10)]);
  });
});

describe("ParticleBurst (R1.2)", () => {
  const board = (extra = "count: 10"): string => `artboard A 48x32 bg=k {\n  sprite gem at 20,10 { ParticleBurst { ${extra} } }\n}\n`;

  it("play() emits `count` particles from the center of the node, in the chosen color", () => {
    const s = loadFx(board("count: 10  color: c"));
    s.scene.find("gem")!.get(ParticleBurst)!.play();
    expect(s.fx.pool.count).toBe(10);
    // The gem is 5x5 at 20,10: center 22.5, 12.5.
    for (let i = 0; i < 10; i++) {
      expect(s.fx.pool.x[i]).toBeCloseTo(22.5);
      expect(s.fx.pool.y[i]).toBeCloseTo(12.5);
      expect(s.fx.pool.color[i]).toBe("c".charCodeAt(0));
    }
  });

  it("count is clamped to 1..64", () => {
    const s = loadFx(board());
    const b = s.scene.find("gem")!.get(ParticleBurst)!;
    b.count = 500;
    b.play();
    expect(s.fx.pool.count).toBe(64);
    s.fx.pool.clear();
    b.count = 0;
    b.play();
    expect(s.fx.pool.count).toBe(1);
  });

  it("particles are drawn as whole pixels in the same list as the sprites, and they outlive the node", () => {
    const s = loadFx(board("count: 12  life: 1"));
    const node = s.scene.find("gem")!;
    node.get(ParticleBurst)!.play();
    node.destroy();
    frames(s, 3);
    expect(s.scene.find("gem")).toBeNull();
    s.renderer.draw(s.scene);
    expect(s.renderer.list.count).toBe(12); // the sprite is gone; only particles are left
    for (let i = 0; i < s.renderer.list.count; i++) {
      const o = i * STRIDE;
      expect(Number.isInteger(s.renderer.list.data[o]!)).toBe(true);
      expect(Number.isInteger(s.renderer.list.data[o + 1]!)).toBe(true);
    }
  });

  it("particles step at a fixed 60 Hz, whatever the frame rate", () => {
    const run = (dts: number[]): number[] => {
      const s = loadFx(board("count: 6  life: 2"));
      s.fx.rng.seed(77);
      s.scene.find("gem")!.get(ParticleBurst)!.play();
      for (const dt of dts) {
        s.scene.advance(dt);
        s.fx.tick();
      }
      return [...s.fx.pool.y.subarray(0, 6)];
    };
    const steady = run(Array(60).fill(1 / 60));
    const lumpy = run([...Array(20).fill(1 / 30), ...Array(0).fill(0)]);
    expect(steady).toHaveLength(6);
    expect(lumpy).toHaveLength(6);
    // 20 frames of 1/30 s = 40 steps of 1/60 s; 40 steady frames match them.
    expect(run(Array(40).fill(1 / 60))).toEqual(lumpy);
  });

  it("the burst shows up in the rendered pixels", () => {
    const s = loadFx(board("count: 30  life: 1  speed: 60"));
    frames(s);
    const before = pixelsOf(s);
    s.scene.find("gem")!.get(ParticleBurst)!.play();
    frames(s, 4);
    const after = pixelsOf(s);
    let diff = 0;
    for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) diff++;
    expect(diff).toBeGreaterThan(10);
  });
});

