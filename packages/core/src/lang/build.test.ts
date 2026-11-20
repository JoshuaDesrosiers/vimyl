import { describe, expect, it } from "vitest";
import { makeIds } from "../ids";
import { build } from "./build";
import { lex } from "./lex";

const env = () => ({ ids: makeIds(), kits: {} });
const count = (ns: { k: unknown[] }[]): number => ns.reduce((s, n) => s + 1 + count(n.k as { k: unknown[] }[]), 0);

describe("lex", () => {
  it("splits operators, groups, quotes and data suffixes", () => {
    expect(lex('a > (b "x y")*2 + c*!K')).toEqual(["a", ">", "(", "b", '"x y"', ")*2", "+", "c*!K"]);
  });
  it("keeps a comparison suffix in one token and runs an open quote to the end", () => {
    expect(lex("bg-pri*CART>0 x")).toEqual(["bg-pri*CART>0", "x"]);
    expect(lex('a "unfinished text')).toEqual(["a", '"unfinished text']);
  });
});

describe("build", () => {
  it("gives row[a, b] and c for 'row > a + b ^ c'", () => {
    const out = build("row > a + b ^ c", env());
    expect(out.map((n) => n.t)).toEqual([["row"], ["c"]]);
    expect(out[0]?.k.map((n) => n.t)).toEqual([["a"], ["b"]]);
  });
  it("repeats a group", () => {
    expect(build("(x)*3", env()).map((n) => n.t[0])).toEqual(["x", "x", "x"]);
  });
  it("expands a kit and puts extra tokens on its root", () => {
    const out = build("@chips mt-2", env());
    expect(out).toHaveLength(1);
    expect(out[0]?.t).toEqual(["strip", "mt-2"]);
    expect(out[0]?.k.length).toBeGreaterThan(1);
  });
  it("resolves user kits first", () => {
    const e = { ids: makeIds(), kits: { mine: "row > a" } };
    expect(build("@mine", e)[0]?.k[0]?.t).toEqual(["a"]);
  });
  it("stops at 400 nodes", () => {
    expect(count(build("((x)*40)*40", env()))).toBe(400);
  });
});
