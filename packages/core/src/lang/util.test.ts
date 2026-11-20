import { describe, expect, it } from "vitest";
import { twColor } from "./colors";
import { util } from "./util";

const ctx = { lofi: false, style: { round: 1 } };
const lofi = { lofi: true, style: { round: 1 } };

describe("util: spacing, size, shape, type, layout", () => {
  it("handles spacing", () => {
    expect(util("p-4", ctx)).toEqual({ padding: "16px" });
    expect(util("-mt-2", ctx)).toEqual({ "margin-top": "-8px" });
    expect(util("-p-2", ctx)).toBeNull();
  });
  it("handles sizes", () => {
    expect(util("w-1/2", ctx)).toEqual({ width: "50%" });
    expect(util("w-[300px]", ctx)).toEqual({ width: "300px" });
  });
  it("handles radius and type", () => {
    expect(util("r-full", ctx)).toEqual({ "border-radius": "999px" });
    expect(util("t-xl", ctx)).toEqual({ "font-size": "20px" });
  });
  it("handles grid columns and absolute position", () => {
    expect(util("g3", ctx)).toEqual({ display: "grid", "grid-template-columns": "repeat(3,minmax(0,1fr))" });
    expect(util("at-10,20", ctx)).toEqual({ position: "absolute", left: "10px", top: "20px" });
  });
  it("returns null for nonsense", () => {
    expect(util("zzz", ctx)).toBeNull();
    expect(util("constructor", ctx)).toBeNull();
  });
});

describe("colors", () => {
  it("applies alpha as a hex suffix", () => {
    expect(util("bg-sky-500/50", ctx)).toEqual({ "background-color": "#0ea5e97f" });
  });
  it("maps fill and stroke to custom properties", () => {
    expect(util("stroke-violet-500", ctx)).toEqual({ "--ps": "#8b5cf6" });
  });
  it("mixes role colors with alpha", () => {
    expect(util("bg-pri/20", ctx)).toEqual({ "background-color": "color-mix(in srgb,var(--c-pri) 20%,transparent)" });
    expect(util("bg-pri", ctx)).toEqual({ "background-color": "var(--c-pri)" });
  });
  it("resolves a chromatic palette to neutral in lo-fi", () => {
    expect(twColor("bg-rose-500", true)).toEqual({ prop: "background-color", c: "#737373" });
    expect(util("bg-rose-500", lofi)).toEqual(util("bg-neutral-500", lofi));
  });
});
