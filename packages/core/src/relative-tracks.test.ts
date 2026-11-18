import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ComponentRegistry, playTimeline, restoreTimeline, scrubTimeline, stopTimeline } from "./index";
import { run } from "./test-support";
import { loadSource } from "./test-support";

const SRC = (keys: string) => `griddle 1
palette p {
  .  transparent
  w  #ffffff
}
artboard A 32x32 {
  rect box at 5,7 size 2x2 fill=w
}
timeline bob 8f fps=8 loop {
  box.x  ${keys}
  box.y  0:0  4:3
}
`;

describe("position tracks are relative (owner decision)", () => {
  it("a key is an offset from where the node is, not an absolute position", () => {
    const { scene } = loadSource(SRC("0:0  2:4  6:-2"), new ComponentRegistry());
    const box = scene.find("box")!;
    scrubTimeline(scene, "bob", 2);
    expect([box.x, box.y]).toEqual([9, 7]);
    scrubTimeline(scene, "bob", 5);
    expect([box.x, box.y]).toEqual([9, 10]);
    scrubTimeline(scene, "bob", 6);
    expect([box.x, box.y]).toEqual([3, 10]);
    restoreTimeline(scene.timelines.get("bob")!);
    expect([box.x, box.y]).toEqual([5, 7]);
  });

  it("stopping a playing position timeline removes its offset instead of snapping to the start position", () => {
    const { scene } = loadSource(SRC("0:0  2:4"), new ComponentRegistry());
    const box = scene.find("box")!;
    playTimeline(scene, "bob");
    run(scene, 20); // past frame 2
    box.x += 10; // moved while animating
    stopTimeline(scene, "bob");
    expect(box.x).toBe(15);
  });

  it("composes with movement: moving the node while it animates keeps both", () => {
    const { scene } = loadSource(SRC("0:0  2:4"), new ComponentRegistry());
    const box = scene.find("box")!;
    scrubTimeline(scene, "bob", 2);
    box.x += 10; // a script or physics moves it
    scrubTimeline(scene, "bob", 0);
    expect(box.x).toBe(15); // offset removed, the movement stays
  });

  it("property: scrubbing any frames in any order, then stopping, restores the rest position", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 7 }), { maxLength: 30 }), (frames) => {
        const { scene } = loadSource(SRC("0:1  3:-4  5:6"), new ComponentRegistry());
        const box = scene.find("box")!;
        for (const f of frames) scrubTimeline(scene, "bob", f);
        restoreTimeline(scene.timelines.get("bob")!);
        return box.x === 5 && box.y === 7;
      }),
    );
  });
});
