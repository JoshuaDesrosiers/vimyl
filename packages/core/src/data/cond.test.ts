import { describe, expect, it } from "vitest";
import { evalCond, interp, parseVal, truthy } from "./cond";

const data = { A: 3, ON: true, OFF: false, NAME: "Sam", EMPTY: "", ZERO: 0, TAB: "1" };

describe("parseVal and truthy", () => {
  it("parses booleans, numbers and strings", () => {
    expect(parseVal("true")).toBe(true);
    expect(parseVal("false")).toBe(false);
    expect(parseVal(" 12 ")).toBe(12);
    expect(parseVal('"hi"')).toBe("hi");
    expect(parseVal("abc")).toBe("abc");
  });
  it("follows the truthiness rules", () => {
    expect([truthy(true), truthy(2), truthy("x")]).toEqual([true, true, true]);
    expect([truthy(false), truthy(0), truthy(""), truthy("false"), truthy("0"), truthy(undefined)]).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe("evalCond", () => {
  it("tests truthiness, with and without !", () => {
    expect(evalCond("ON", data)).toBe(true);
    expect(evalCond("!ON", data)).toBe(false);
    expect(evalCond("OFF", data)).toBe(false);
    expect(evalCond("!MISSING", data)).toBe(true);
  });
  it("compares with every operator", () => {
    expect(evalCond("A==3", data)).toBe(true);
    expect(evalCond("A!=3", data)).toBe(false);
    expect(evalCond("A>=3", data)).toBe(true);
    expect(evalCond("A<=2", data)).toBe(false);
    expect(evalCond("A>2", data)).toBe(true);
    expect(evalCond("A<3", data)).toBe(false);
    expect(evalCond("NAME==Sam", data)).toBe(true);
    expect(evalCond("TAB==1", data)).toBe(true);
    expect(evalCond("ON==true", data)).toBe(true);
  });
  it("is false for bad syntax", () => {
    expect(evalCond("3x", data)).toBe(false);
  });
});

describe("interp", () => {
  it("replaces known keys and leaves unknown ones", () => {
    expect(interp("Hi {NAME}, {A} items, {NOPE}", data)).toBe("Hi Sam, 3 items, {NOPE}");
  });
});
