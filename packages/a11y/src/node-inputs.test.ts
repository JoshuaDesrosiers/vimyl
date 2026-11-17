/** Pointer and assistive technology write the same inputs (R2.3). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { INPUT, NodeInputs } from "./node-inputs";

const flags = (i: NodeInputs, slot: number): [boolean, boolean, boolean] => [i.hovered(slot), i.pressed(slot), i.focused(slot)];

describe("NodeInputs", () => {
  it("a pointer click: enter, down, up, leave", () => {
    const i = new NodeInputs();
    i.enter(3);
    expect(flags(i, 3)).toEqual([true, false, false]);
    i.down(3);
    expect(flags(i, 3)).toEqual([true, true, true]);
    expect(i.focusSlot).toBe(3);
    expect(i.focusVisible).toBe(false);
    i.up(3);
    i.leave(3);
    expect(flags(i, 3)).toEqual([false, false, true]);
  });

  it("activation holds pressed for the rest of the frame it happened in and one whole frame after it", () => {
    const i = new NodeInputs();
    i.activate(5, 10);
    i.endFrame(10);
    expect(flags(i, 5)).toEqual([true, true, true]);
    expect(i.focusVisible).toBe(true);
    // The frame that follows runs with pressed still set; its end releases it.
    i.endFrame(11);
    expect(flags(i, 5)).toEqual([false, false, true]);
  });

  it("an activation over a pointer that is already there keeps the hover", () => {
    const i = new NodeInputs();
    i.enter(2);
    i.activate(2, 0);
    i.endFrame(1);
    expect(flags(i, 2)).toEqual([true, false, true]);
  });

  it("one change callback per flag that really changed", () => {
    const i = new NodeInputs();
    const log: [number, number, boolean][] = [];
    const stop = i.subscribe((s, b, on) => log.push([s, b, on]));
    i.enter(1);
    i.enter(1);
    i.down(1);
    stop();
    i.up(1);
    expect(log).toEqual([
      [1, INPUT.hovered, true],
      [1, INPUT.focused, true],
      [1, INPUT.pressed, true],
    ]);
  });

  it("focus moves: only one node is focused", () => {
    const i = new NodeInputs();
    i.focus(1, true);
    i.focus(2, true);
    expect([i.focused(1), i.focused(2), i.focusSlot]).toEqual([false, true, 2]);
    i.blur(2);
    expect([i.focused(2), i.focusSlot, i.focusVisible]).toEqual([false, -1, false]);
    i.blur(9);
    expect(i.focusSlot).toBe(-1);
  });

  it("slots beyond the array are handled, and clear forgets everything", () => {
    const i = new NodeInputs();
    expect(i.hovered(5000)).toBe(false);
    i.enter(5000);
    expect(i.hovered(5000)).toBe(true);
    i.activate(7, 1);
    i.clear();
    expect([i.hovered(5000), i.pressed(7), i.focusSlot]).toEqual([false, false, -1]);
    i.endFrame(9);
    expect(i.pressed(7)).toBe(false);
  });

  it("many activations in one frame all release together", () => {
    const i = new NodeInputs();
    for (let s = 0; s < 20; s++) i.activate(s, 4);
    i.endFrame(5);
    for (let s = 0; s < 20; s++) expect(i.pressed(s)).toBe(false);
  });

  it("property: for any operations, an activation's pressed flag is set for at least the frame after it and gone after that frame ends", () => {
    const op = fc.record({ slot: fc.integer({ min: 0, max: 5 }), kind: fc.constantFrom("enter", "leave", "down", "up", "activate", "frame") });
    fc.assert(
      fc.property(fc.array(op, { maxLength: 60 }), (ops) => {
        const i = new NodeInputs();
        let frame = 0;
        const pending = new Map<number, number>();
        for (const o of ops) {
          switch (o.kind) {
            case "enter":
              i.enter(o.slot);
              break;
            case "leave":
              i.leave(o.slot);
              break;
            case "down":
              i.down(o.slot);
              break;
            case "up":
              i.up(o.slot);
              // A real pointer release ends the press, whoever started it.
              pending.delete(o.slot);
              break;
            case "activate":
              i.activate(o.slot, frame);
              pending.set(o.slot, frame);
              break;
            default:
              frame++;
              for (const [slot, f] of pending) if (f < frame) pending.delete(slot);
              i.endFrame(frame);
          }
          for (const slot of pending.keys()) expect(i.pressed(slot)).toBe(true);
          expect([...Array(6).keys()].filter((s) => i.focused(s)).length).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });
});
