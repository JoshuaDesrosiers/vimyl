/**
 * `when node.hovered | pressed | focused` in machines (spec `grd-language` R11.3, wired by `runtime-player`), and `scene.emit`.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ComponentRegistry, type NodeInputSource } from "./index";
import { loadSource, run } from "./test-support";

const SRC = `griddle 1
palette p { k #000000 }
viewmodel Menu {
  armed: bool = true
  hovered: bool = false
}
artboard A 32x32 {
  rect start_btn at 0,0 size 8x8 fill=k
  rect other at 10,0 size 8x8 fill=k
}
machine Logic {
  initial idle
  state idle { }
  state glow { }
  state down { }
  state both { }
  idle -> down when start_btn.pressed
  idle -> glow when start_btn.hovered
  glow -> idle when not start_btn.hovered
  glow -> both when start_btn.focused and other.hovered
  *    -> idle when Menu.hovered
}
`;

/** A store a test sets by hand. */
class Flags implements NodeInputSource {
  hov = new Set<number>();
  prs = new Set<number>();
  foc = new Set<number>();
  hovered(s: number): boolean {
    return this.hov.has(s);
  }
  pressed(s: number): boolean {
    return this.prs.has(s);
  }
  focused(s: number): boolean {
    return this.foc.has(s);
  }
}

function load(src = SRC) {
  const { scene, diagnostics } = loadSource(src, new ComponentRegistry());
  const flags = new Flags();
  scene.nodeInputs = flags;
  const state = (): string => scene.machines[0]!.machine.states[scene.machines[0]!.machine.state]!;
  return { scene, diagnostics, flags, state, slot: (id: string) => scene.find(id)!.slot };
}

describe("node input conditions in machines", () => {
  it("compiles without diagnostics and reads false when nothing feeds inputs", () => {
    const t = loadSource(SRC, new ComponentRegistry());
    expect(t.diagnostics).toEqual([]);
    run(t.scene, 5);
    expect(t.scene.machines[0]!.machine.states[t.scene.machines[0]!.machine.state]).toBe("idle");
  });

  it("follows hovered, with an exit by `not`", () => {
    const t = load();
    run(t.scene, 2);
    expect(t.state()).toBe("idle");
    t.flags.hov.add(t.slot("start_btn"));
    run(t.scene, 1);
    expect(t.state()).toBe("glow");
    t.flags.hov.delete(t.slot("start_btn"));
    run(t.scene, 1);
    expect(t.state()).toBe("idle");
  });

  it("first match wins: pressed is declared before hovered", () => {
    const t = load();
    t.flags.hov.add(t.slot("start_btn"));
    t.flags.prs.add(t.slot("start_btn"));
    run(t.scene, 1);
    expect(t.state()).toBe("down");
  });

  it("combines inputs of two nodes", () => {
    const t = load();
    t.flags.hov.add(t.slot("start_btn"));
    run(t.scene, 1);
    expect(t.state()).toBe("glow");
    t.flags.foc.add(t.slot("start_btn"));
    run(t.scene, 1);
    expect(t.state()).toBe("glow");
    t.flags.hov.add(t.slot("other"));
    run(t.scene, 1);
    expect(t.state()).toBe("both");
  });

  it("a view model property of the same name still wins", () => {
    const t = load();
    t.flags.hov.add(t.slot("start_btn"));
    run(t.scene, 1);
    expect(t.state()).toBe("glow");
    t.scene.viewModels.get("Menu")!.data.hovered = true;
    run(t.scene, 1);
    expect(t.state()).toBe("idle");
  });

  it("an unknown node warns once at load and reads false", () => {
    const src = SRC.replace("when start_btn.pressed", "when ghost.pressed");
    const t = load(src);
    expect(t.diagnostics.map((d) => d.code)).toEqual(["core/unknown-path"]);
    expect(t.diagnostics[0]!.message).toContain("ghost");
    run(t.scene, 3);
    expect(t.state()).toBe("idle");
  });

  it("a freed slot that another node reuses does not leak its state into the condition", () => {
    const src = `griddle 1
palette p { k #000000 }
artboard A 32x32 {
  group holder
}
machine Logic {
  initial a
  state a { }
  state b { }
  a -> b when holder.hovered
}
`;
    const t = load(src);
    const holder = t.scene.find("holder")!;
    const slot = holder.slot;
    holder.destroy();
    run(t.scene, 1);
    const other = t.scene.createNode("group", "newcomer", t.scene.root);
    expect(other.slot).toBe(slot);
    t.flags.hov.add(slot);
    run(t.scene, 2);
    expect(t.state()).toBe("a");
  });

  it("property: the machine state is a function of the flags, whatever order they change in", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom("start_btn", "other"), fc.constantFrom("hov", "prs", "foc"), fc.boolean()), { maxLength: 40 }), (steps) => {
        const t = load();
        for (const [id, kind, on] of steps) {
          const set = kind === "hov" ? t.flags.hov : kind === "prs" ? t.flags.prs : t.flags.foc;
          if (on) set.add(t.slot(id));
          else set.delete(t.slot(id));
          run(t.scene, 1);
          expect(["idle", "glow", "down", "both"]).toContain(t.state());
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("scene.emit", () => {
  it("delivers the name and payload to onEvent, and is silent without a listener", () => {
    const t = load();
    expect(() => t.scene.emit("nobody")).not.toThrow();
    const seen: [string, unknown][] = [];
    t.scene.onEvent = (n, p) => seen.push([n, p]);
    t.scene.emit("level-complete", { score: 3 });
    t.scene.emit("bare");
    expect(seen).toEqual([
      ["level-complete", { score: 3 }],
      ["bare", undefined],
    ]);
  });
});
