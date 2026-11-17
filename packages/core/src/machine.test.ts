import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ComponentRegistry, TRIGGER, playTimeline, scrubTimeline, stopTimeline, ViewModelInstance, createMachine, pickTransition, stepMachine, type Machine, type Timeline, type Transition } from "./index";
import { parse, type ViewModelNode } from "@griddle/lang";
import { loadSource, run } from "./test-support";

const SRC = `griddle 1

viewmodel Player {
  name: text = "BOO!"
  hp: number = 72 range 0..100
  score: number = 0
  isHurt: trigger
  go: trigger
}

artboard Hud 96x64 bg=k {
  sprite ghost at 10,42
  sprite moon at 6,6
  text message at 28,20 "start" color=y bind Player.name
  nineslice hp_bar: bar at 38,32 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100
  }
  text score at 28,43 color=c bind "SCORE {Player.score}"
}

timeline idle_float 16f fps=8 loop {
  ghost.frame  0:0  4:1  8:0  12:1
  moon.y       0:0  8:1
}
timeline hurt_flash 8f fps=12 {
  message.text   0:"OUCH!"
  message.color  0:r  3:w  6:r
}
timeline low_blink 6f fps=8 loop {
  hp_fill.sprite   0:fill_low
  hp_fill.visible  0:1  3:0
}

machine Hud_Logic {
  initial idle
  state idle { play idle_float }
  state low  { play idle_float  play low_blink }
  state hurt { play hurt_flash }

  *    -> hurt on Player.isHurt
  idle -> low  when Player.hp < 25
  low  -> idle when Player.hp >= 25
  hurt -> idle after end
}
`;

function hud() {
  const { scene } = loadSource(SRC, new ComponentRegistry());
  const vm = scene.viewModels.get("Player")!;
  const runner = scene.machines[0]!;
  const state = () => runner.machine.states[runner.machine.state]!;
  return { scene, vm, runner, state };
}

describe("state machines (R6.2)", () => {
  it("starts in the initial state and follows when-transitions", () => {
    const { scene, vm, state } = hud();
    expect(state()).toBe("idle");
    run(scene, 3);
    expect(state()).toBe("idle");
    vm.data.hp = 10;
    run(scene, 1);
    expect(state()).toBe("low");
    vm.data.hp = 80;
    run(scene, 1);
    expect(state()).toBe("idle");
  });

  it("a trigger from Any state wins over a when-transition that is also true", () => {
    const { scene, vm, state } = hud();
    vm.data.hp = 10; // idle -> low is eligible
    (vm.data.isHurt as () => void)(); // and so is * -> hurt
    run(scene, 1);
    expect(state()).toBe("hurt");
  });

  it("takes at most one transition per tick, and consumes the trigger", () => {
    const { scene, vm, state, runner } = hud();
    vm.data.hp = 10;
    (vm.data.isHurt as () => void)();
    run(scene, 1);
    expect(state()).toBe("hurt");
    expect(vm.fired[vm.indexOf("isHurt")]).toBe(0);
    run(scene, 1);
    expect(state()).toBe("hurt"); // not an immediate second step
    expect(runner.machine.lastTransition).toBe(0);
  });

  it("does not re-enter the same state through Any", () => {
    const { scene, vm, runner } = hud();
    (vm.data.isHurt as () => void)();
    run(scene, 1);
    const enteredAt = runner.machine.entered;
    (vm.data.isHurt as () => void)();
    run(scene, 1);
    expect(runner.machine.entered).toBe(enteredAt);
  });

  it("'after end' fires when every timeline of the state has finished", () => {
    const { scene, vm, state } = hud();
    (vm.data.isHurt as () => void)();
    run(scene, 1);
    expect(state()).toBe("hurt");
    run(scene, 30); // 8 frames at 12 fps = 667 ms = 40 ticks
    expect(state()).toBe("hurt");
    run(scene, 15);
    expect(state()).toBe("idle");
  });

  it("announces state changes", () => {
    const { scene, vm } = hud();
    const seen: string[] = [];
    scene.onStateChange = (m, s) => seen.push(`${m}:${s}`);
    vm.data.hp = 5;
    run(scene, 1);
    expect(seen).toEqual(["Hud_Logic:low"]);
  });

  it("'after N ms' waits N ms in the state", () => {
    const src = `griddle 1
artboard A 8x8 { group g }
timeline t 2f fps=1 { g.x 0:0 }
machine M {
  initial a
  state a { play t }
  state b { play t }
  a -> b after 500ms
  b -> a after 100ms
}
`;
    const { scene } = loadSource(src, new ComponentRegistry());
    const m = scene.machines[0]!.machine;
    run(scene, 29);
    expect(m.states[m.state]).toBe("a");
    run(scene, 3);
    expect(m.states[m.state]).toBe("b");
    run(scene, 7);
    expect(m.states[m.state]).toBe("a");
  });
});

describe("timelines with hold keys (R6.2)", () => {
  it("holds each key until the next and loops", () => {
    const { scene } = hud();
    const ghost = scene.find("ghost")!;
    const frames: number[] = [];
    for (let i = 0; i < 80; i++) {
      scene.advance(1 / 60);
      frames.push(ghost.frame);
    }
    expect(frames[0]).toBe(0);
    expect(new Set(frames)).toEqual(new Set([0, 1]));
    // 8 fps: key frame 4 is at 500 ms = tick 30; key frame 8 back to 0 at 1000 ms.
    expect(frames[28]).toBe(0);
    expect(frames[31]).toBe(1);
    expect(frames[62]).toBe(0);
    // Loops after 16 frames = 2 s = 120 ticks.
    for (let i = 0; i < 60; i++) scene.advance(1 / 60);
    expect(ghost.frame).toBe(0);
  });

  it("restores base values and re-asserts bindings when a state is left", () => {
    const { scene, vm } = hud();
    const message = scene.find("message")!;
    const fill = scene.find("hp_fill")!;
    expect(message.text).toBe("BOO!");
    vm.data.hp = 10;
    run(scene, 1);
    expect(fill.sprite).toBe("fill_low");
    expect(fill.visible).toBe(true);
    run(scene, 25); // past key frame 3 at 8 fps: blink off
    expect(fill.visible).toBe(false);
    vm.data.hp = 90;
    run(scene, 1);
    expect(fill.sprite).toBe("fill"); // base value
    expect(fill.visible).toBe(true);
    expect(fill.value).toBeCloseTo(0.9, 5); // the binding wrote again

    (vm.data.isHurt as () => void)();
    run(scene, 1);
    expect(message.text).toBe("OUCH!");
    expect(message.color).toBe("r");
    run(scene, 60);
    expect(message.text).toBe("BOO!"); // the bound value takes over again
    expect(message.color).toBe("y");
  });

  it("standalone playback and scrubbing", () => {
    const { scene } = hud();
    const message = scene.find("message")!;
    expect(scrubTimeline(scene, "hurt_flash", 4)).toBe(true);
    expect(message.color).toBe("w");
    expect(scrubTimeline(scene, "nope", 0)).toBe(false);
    stopTimeline(scene, "hurt_flash");
    expect(playTimeline(scene, "hurt_flash")).toBe(true);
    run(scene, 1);
    expect(message.text).toBe("OUCH!");
    stopTimeline(scene, "hurt_flash");
    run(scene, 1);
    expect(message.text).toBe("BOO!");
  });

  it("skips tracks for nodes that are not in the artboard, with a diagnostic", () => {
    const src = `griddle 1
artboard A 8x8 { group g }
timeline t 2f fps=1 { other.x 0:1  g.x 0:5 }
machine M { initial a  state a { play t } }
`;
    const { scene, diagnostics } = loadSource(src, new ComponentRegistry());
    expect(diagnostics.map((d) => d.code)).toEqual(["core/timeline-node"]);
    expect(scene.find("g")!.x).toBe(5);
  });
});

describe("bindings with dirty tracking (R6.3)", () => {
  it("recompute only when a source path changes", () => {
    const { scene, vm } = hud();
    let evaluations = 0;
    const original = scene.bindings.map((b) => b.evaluate);
    scene.bindings.forEach((b, i) => {
      (b as { evaluate: () => unknown }).evaluate = () => {
        evaluations++;
        return original[i]!();
      };
    });
    run(scene, 10);
    expect(evaluations).toBe(0);
    vm.data.score = 5;
    run(scene, 1);
    expect(evaluations).toBe(1); // only the score text, not hp or name
    expect(scene.find("score")!.text).toBe("SCORE 5");
    vm.data.score = 5; // same value: no change, no work
    run(scene, 1);
    expect(evaluations).toBe(1);
    vm.data.hp = 50;
    run(scene, 1);
    expect(evaluations).toBe(2);
    expect(scene.find("hp_fill")!.value).toBe(0.5);
  });

  it("settle gives the first frame bound values before any advance", () => {
    const { scene } = hud();
    expect(scene.find("message")!.text).toBe("BOO!");
    expect(scene.find("score")!.text).toBe("SCORE 0");
    expect(scene.find("hp_fill")!.value).toBeCloseTo(0.72, 5);
  });

  it("clamps number writes to the declared range and converts types", () => {
    const { vm } = hud();
    vm.data.hp = 150;
    expect(vm.data.hp).toBe(100);
    vm.data.hp = -5;
    expect(vm.data.hp).toBe(0);
    vm.data.hp = Number.NaN;
    expect(vm.data.hp).toBe(0);
    vm.data.name = 42;
    expect(vm.data.name).toBe("42");
    expect(vm.set("score", "7")).toBe(true);
    expect(vm.get("score")).toBe(7);
    expect(vm.set("missing", 1)).toBe(false);
  });

  it("reports paths that do not exist", () => {
    const src = `griddle 1
viewmodel P { a: number = 1 }
artboard A 8x8 { text t at 0,0 "x" bind P.b
  text u at 0,0 "x" bind Q.a }
`;
    const { diagnostics } = loadSource(src, new ComponentRegistry());
    expect(diagnostics.map((d) => d.code).sort()).toEqual(["core/unknown-path", "core/unknown-viewmodel"]);
  });
});

describe("expressions", () => {
  const evalIn = (expr: string, setup = "") => {
    const src = `griddle 1
viewmodel V { n: number = 6  m: number = 4  s: text = "ab"  b: bool = true  fire: trigger }
artboard A 8x8 { text t at 0,0 "" bind ${expr} }
${setup}`;
    const { scene } = loadSource(src, new ComponentRegistry());
    return scene.find("t")!.text;
  };

  it("does arithmetic with precedence", () => {
    expect(evalIn("V.n + V.m * 2")).toBe("14");
    expect(evalIn("(V.n + V.m) * 2")).toBe("20");
    expect(evalIn("V.n % 4 - 1")).toBe("1");
    expect(evalIn("-V.n")).toBe("-6");
  });

  it("compares and combines booleans", () => {
    expect(evalIn("V.n > V.m and V.b")).toBe("true");
    expect(evalIn("V.n < V.m or not V.b")).toBe("false");
    expect(evalIn("V.n == 6")).toBe("true");
    expect(evalIn("V.n != 6")).toBe("false");
    expect(evalIn("V.n >= 6 and V.m <= 4")).toBe("true");
  });

  it("concatenates strings and interpolates templates", () => {
    expect(evalIn(`V.s + "!"`)).toBe("ab!");
    expect(evalIn(`"n={V.n} m={V.m}"`)).toBe("n=6 m=4");
  });

  it("never produces NaN or Infinity from division", () => {
    expect(evalIn("V.n / 0")).toBe("0");
    expect(evalIn("V.n % 0")).toBe("0");
  });
});

// ---------------------------------------------------------------- property: machines stay in declared states

function vmWith(props: string): ViewModelInstance {
  const { file } = parse(`griddle 1\nviewmodel V { ${props} }\n`);
  return new ViewModelInstance(file.decls[0] as ViewModelNode);
}

describe("state machine invariants", () => {
  const stateCount = 4;
  const timeline: Timeline = { name: "t", frames: 4, fps: 8, loop: false, tracks: [] };
  const loopTl: Timeline = { name: "l", frames: 4, fps: 8, loop: true, tracks: [] };

  const transitionArb = fc.record({
    from: fc.integer({ min: -1, max: stateCount - 1 }),
    to: fc.integer({ min: 0, max: stateCount - 1 }),
    kind: fc.constantFrom(TRIGGER.on, TRIGGER.when, TRIGGER.afterEnd, TRIGGER.afterMs),
    threshold: fc.integer({ min: 0, max: 100 }),
    ms: fc.integer({ min: 0, max: 2000 }),
    below: fc.boolean(),
  });
  const inputArb = fc.record({ hp: fc.integer({ min: -50, max: 150 }), fire: fc.boolean(), dt: fc.integer({ min: 0, max: 700 }) });

  it("any input sequence keeps the machine in a declared state", () => {
    fc.assert(
      fc.property(
        fc.array(transitionArb, { maxLength: 10 }),
        fc.array(fc.boolean(), { minLength: stateCount, maxLength: stateCount }),
        fc.integer({ min: 0, max: stateCount - 1 }),
        fc.array(inputArb, { maxLength: 80 }),
        (ts, loops, initial, inputs) => {
          const vm = vmWith("hp: number = 50 range 0..100  fire: trigger");
          const transitions: Transition[] = ts.map((t) => ({
            from: t.from,
            to: t.to,
            kind: t.kind,
            source: t.kind === TRIGGER.on ? { vm, index: 1 } : null,
            when: t.kind === TRIGGER.when ? () => (t.below ? (vm.get("hp") as number) < t.threshold : (vm.get("hp") as number) >= t.threshold) : null,
            ms: t.ms,
          }));
          const machine: Machine = createMachine(
            {
              name: "M",
              states: ["s0", "s1", "s2", "s3"],
              plays: loops.map((l) => [l ? loopTl : timeline]),
              transitions,
              initial,
            },
            0,
          );
          let now = 0;
          for (const input of inputs) {
            now += input.dt;
            vm.set("hp", input.hp);
            if (input.fire) vm.fire(1);
            const before = machine.state;
            const taken = stepMachine(machine, now);
            vm.clearTriggers();
            expect(machine.state).toBeGreaterThanOrEqual(0);
            expect(machine.state).toBeLessThan(stateCount);
            if (taken < 0) expect(machine.state).toBe(before);
            else {
              const t = transitions[taken]!;
              expect(machine.state).toBe(t.to);
              expect(t.from === -1 || t.from === before).toBe(true);
              expect(t.from === -1 ? t.to !== before : true).toBe(true);
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("pickTransition respects the order: trigger, then when, then after", () => {
    fc.assert(
      fc.property(fc.shuffledSubarray([TRIGGER.on, TRIGGER.when, TRIGGER.afterEnd, TRIGGER.afterMs], { minLength: 4, maxLength: 4 }), (order) => {
        const vm = vmWith("fire: trigger");
        vm.fire(0);
        const transitions: Transition[] = order.map((kind, i) => ({
          from: 0,
          to: i === 0 ? 1 : i === 1 ? 2 : i === 2 ? 3 : 4,
          kind,
          source: kind === TRIGGER.on ? { vm, index: 0 } : null,
          when: kind === TRIGGER.when ? () => true : null,
          ms: 0,
        }));
        const m = createMachine({ name: "M", states: ["a", "b", "c", "d", "e"], plays: [[], [], [], [], []], transitions, initial: 0 }, 0);
        const first = pickTransition(m, 1000);
        const expectedKind = TRIGGER.on; // all four are eligible; the trigger always goes first
        expect(transitions[first]!.kind).toBe(expectedKind);
        vm.clearTriggers();
        const second = pickTransition(m, 1000);
        expect(transitions[second]!.kind).toBe(TRIGGER.when);
        const rest = transitions.filter((t) => t.kind === TRIGGER.afterEnd || t.kind === TRIGGER.afterMs);
        expect(rest).toHaveLength(2);
      }),
      { numRuns: 24 },
    );
  });
});
