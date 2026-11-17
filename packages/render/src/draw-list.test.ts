import { describe, expect, it } from "vitest";
import { DrawList, FLAG, STRIDE, colorBits } from "./draw-list";

describe("DrawList (R1.1)", () => {
  it("packs instances as [x, y, w, h, u, v, uw, vh, slot, flags]", () => {
    const l = new DrawList(4);
    l.push(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
    expect(l.count).toBe(1);
    expect(Array.from(l.data.subarray(0, STRIDE))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("helpers set flags and the color index", () => {
    const l = new DrawList();
    l.solid(0, 0, 2, 2, 1, 7);
    l.mask(0, 0, 3, 5, 10, 11, 0, 4);
    l.sprite(0, 0, 4, 4, 1, 2, 0, FLAG.FLIP_X);
    expect(l.data[9]).toBe(FLAG.SOLID | colorBits(7));
    expect(l.data[STRIDE + 9]).toBe(FLAG.MASK | colorBits(4));
    expect(l.data[2 * STRIDE + 9]).toBe(FLAG.FLIP_X);
    expect(l.data[2 * STRIDE + 6]).toBe(4);
  });

  it("drops quads with no area", () => {
    const l = new DrawList();
    l.push(0, 0, 0, 5, 0, 0, 0, 0, 0, 0);
    l.push(0, 0, 5, -1, 0, 0, 0, 0, 0, 0);
    expect(l.count).toBe(0);
  });

  it("grows by doubling only when full and keeps its contents; clear keeps the memory", () => {
    const l = new DrawList(2);
    for (let i = 0; i < 5; i++) l.push(i, 0, 1, 1, 0, 0, 1, 1, 0, 0);
    expect(l.capacity).toBe(8);
    expect(l.data[4 * STRIDE]).toBe(4);
    const data = l.data;
    l.clear();
    for (let i = 0; i < 8; i++) l.push(i, 0, 1, 1, 0, 0, 1, 1, 0, 0);
    expect(l.data).toBe(data);
  });
});
