import { describe, expect, it } from "vitest";
import { makeIds } from "../ids";
import type { Env } from "../types";
import { catOf, strip, valid } from "./validate";

const env: Env = {
  ids: makeIds(),
  kits: {},
  user: new Set(["mything"]),
  userPats: {},
  paths: {},
  screens: [{ name: "Cart" }],
};

const rows: [string, string, boolean][] = [
  ["row", "layout", true],
  ["at-10,20", "layout", true],
  ["p-4", "space", true],
  ["-mt-2", "space", true],
  ["t-xl", "type", true],
  ["bg-pri/20", "color", true],
  ["hov:lift", "motion", true],
  ["in-up", "motion", true],
  ["lazy", "motion", true],
  ["lazy-1200", "motion", true],
  ['"Hello"', "content", true],
  ["click-Cart", "act", true],
  ["hidden*!MENU", "data", true],
  ["@navbar", "kit", true],
  ["btn", "pat", true],
  ["@nokit", "kit", false],
  ["zzz", "layout", false],
  ["p-4*3", "space", true],
  ["focus-lost-set-A=1", "act", true],
  ['after-2000-"Cart"', "act", true],
  ["every-50-inc-A", "act", false],
  ["key-enter-back", "act", true],
  ["key-f13-back", "act", false],
  ["type-NAME", "act", true],
];

describe("valid and catOf", () => {
  for (const [tok, cat, ok] of rows) {
    it(`${tok} is ${cat}, ${ok ? "valid" : "invalid"}`, () => {
      expect(catOf(tok)).toBe(cat);
      expect(valid(tok, env)).toBe(ok);
    });
  }
  it("accepts user classes and bare *N", () => {
    expect(valid("mything", env)).toBe(true);
    expect(valid("*3", env)).toBe(true);
  });
  it("strips leading variants", () => {
    expect(strip("md:hov:bg-pri")).toBe("bg-pri");
  });
});
