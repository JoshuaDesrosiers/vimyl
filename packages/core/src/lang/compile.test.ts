import { describe, expect, it } from "vitest";
import { makeIds } from "../ids";
import type { Ctx } from "../types";
import { compile } from "./compile";

const ctx = (over: Partial<Ctx> = {}): Ctx => ({
  ids: makeIds(),
  kits: {},
  user: new Set(),
  userPats: {},
  paths: {},
  screens: [{ name: "Home" }, { name: "Cart" }],
  dark: false,
  lofi: false,
  dev: "mobile",
  w: 390,
  data: {},
  style: { round: 1 },
  ...over,
});
const c = (t: string[], over: Partial<Ctx> = {}) => compile({ id: "e1", t, k: [] }, ctx(over));

describe("compile", () => {
  it("collects event tokens in order", () => {
    const r = c(["key-b-set-PANEL=1", "hover-show-TIP"]);
    expect(r.events).toEqual([
      { on: "key", act: "set-PANEL=1", key: "b" },
      { on: "hover", act: "show-TIP" },
    ]);
  });
  it("applies md:row only from 768px wide, and counts it valid either way", () => {
    const narrow = c(["md:row"], { w: 500 });
    expect(narrow.base).toEqual({});
    expect(narrow.unknown).toEqual([]);
    expect(c(["md:row"], { w: 900 }).base).toEqual({ display: "flex", "flex-direction": "row" });
  });
  it("applies nothing for dark:bg-ink while dark is off", () => {
    const r = c(["dark:bg-ink"]);
    expect(r.base).toEqual({});
    expect(r.unknown).toEqual([]);
    expect(c(["dark:bg-ink"], { dark: true }).base).toEqual({ "background-color": "var(--c-ink)" });
  });
  it("writes hov: declarations into hov", () => {
    const r = c(["hov:bg-pri"]);
    expect(r.hov).toEqual({ "background-color": "var(--c-pri)" });
    expect(r.base).toEqual({});
  });
  it("hides with hidden*!MENU and applies bg-pri*CART>0 on a condition", () => {
    expect(c(["hidden*!MENU"], { data: { MENU: false } }).base.display).toBe("none");
    expect(c(["hidden*!MENU"], { data: { MENU: true } }).base.display).toBeUndefined();
    expect(c(["bg-pri*CART>0"], { data: { CART: 2 } }).base["background-color"]).toBe("var(--c-pri)");
    const off = c(["bg-pri*CART>0"], { data: { CART: 0 } });
    expect(off.base).toEqual({});
    expect(off.unknown).toEqual([]);
  });
  it("expands a pattern such as btn", () => {
    const r = c(["btn"]);
    expect(r.base.display).toBe("flex");
    expect(r.base["background-color"]).toBe("var(--c-pri)");
    expect(r.unknown).toEqual([]);
  });
  it("expands a user alias", () => {
    expect(c(["mine"], { userPats: { mine: ["col", "gap-2"] } }).base).toMatchObject({ "flex-direction": "column", gap: "8px" });
  });
  it("keeps quoted text with its {KEY} for later interpolation", () => {
    expect(c(['"Hi {NAME}"']).content).toEqual({ kind: "text", text: "Hi {NAME}" });
  });
  it("records click actions", () => {
    expect(c(["click-toggle-X"]).click).toEqual(["toggle-X"]);
    expect(c(["click-Cart"]).click).toEqual(["Cart"]);
    expect(c(["click-Nowhere"]).unknown).toEqual(["click-Nowhere"]);
  });
  it("compiles a path with stroke width and draw", () => {
    const r = c(["path-wave", "sw-4", "draw"]);
    expect(r.content?.kind).toBe("path");
    expect(r.base["--sw"]).toBe("4px");
    expect(r.pdraw).toBe(true);
  });
  it("flags unknown classes and records user classes", () => {
    expect(c(["zzz"]).unknown).toEqual(["zzz"]);
    const r = c(["zzz"], { user: new Set(["zzz"]) });
    expect(r.userClasses).toEqual(["zzz"]);
    expect(r.unknown).toEqual([]);
  });
});
