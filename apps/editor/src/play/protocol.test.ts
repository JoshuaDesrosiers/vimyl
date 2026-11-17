import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseFromFrame, parseToFrame, type FromFrame, type ToFrame } from "./protocol";

const toFrame: ToFrame[] = [
  { t: "load", id: 1, source: "griddle 1\n", artboard: "Hud", scripts: { "scripts/A.ts": "exports.A = 1" } },
  { t: "play" },
  { t: "pause" },
  { t: "stop" },
  { t: "patch", patches: [{ k: "pos", id: "a", x: 1, y: 2 }, { k: "size", id: "a", w: 3, h: 4 }, { k: "str", id: "a", prop: "text", value: "x" }, { k: "field", id: "a", type: "RigidBody", key: "body", value: { t: "ident", v: "fixed" } }, { k: "vm", vm: "Player", prop: "hp", value: 50 }] },
  { t: "setData", path: "Player.hp", value: 50 },
  { t: "setData", path: "Player.name", value: "x" },
  { t: "fire", path: "Player.isHurt" },
];
const fromFrame: FromFrame[] = [
  { t: "ready" },
  { t: "escape" },
  { t: "loaded", id: 3, ok: true, diagnostics: [{ severity: "warning", code: "x", message: "m", where: "n" }], entities: 11 },
  { t: "state", machine: "M", state: "idle" },
  { t: "data", changes: [["Player.hp", 3], ["Player.name", "a"], ["Player.alive", true]] },
  { t: "diag", d: { severity: "error", code: "c", message: "boom" } },
  { t: "stats", ms: 0.25, ents: 12 },
];

describe("protocol", () => {
  it("every valid message survives a JSON trip and parses to itself", () => {
    for (const m of toFrame) expect(parseToFrame(JSON.parse(JSON.stringify(m)))).toEqual(m);
    for (const m of fromFrame) expect(parseFromFrame(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it("anything else is null and never throws, in either direction", () => {
    fc.assert(
      fc.property(fc.anything(), (x) => {
        parseToFrame(x);
        parseFromFrame(x);
      }),
      { numRuns: 500 },
    );
    fc.assert(
      fc.property(fc.jsonValue(), (x) => {
        const a = parseToFrame(x);
        if (a !== null) expect(toFrame.map((m) => m.t)).toContain(a.t);
      }),
      { numRuns: 500 },
    );
    for (const bad of [null, undefined, 5, "load", [], {}, { t: "nope" }, { t: "load" }, { t: "load", id: "1", source: "", artboard: "", scripts: {} }, { t: "load", id: 1, source: "", artboard: "", scripts: { a: 1 } }, { t: "patch", patches: [{ k: "pos" }] }, { t: "patch", patches: "x" }, { t: "setData", path: "a", value: {} }, { t: "setData", path: "a", value: Number.NaN }, { t: "fire" }]) expect(parseToFrame(bad)).toBeNull();
    for (const bad of [null, { t: "loaded", id: 1, ok: true, diagnostics: [{}], entities: 1 }, { t: "data", changes: [["a"]] }, { t: "data", changes: [["a", {}]] }, { t: "diag", d: { severity: "fatal", code: "c", message: "m" } }, { t: "stats", ms: "1", ents: 1 }, { t: "state", machine: 1, state: "a" }]) expect(parseFromFrame(bad)).toBeNull();
  });

  it("a hostile script map cannot reach the prototype", () => {
    const raw = JSON.parse('{"t":"load","id":1,"source":"","artboard":"A","scripts":{"__proto__":"x","constructor":"y","a":"z"}}');
    const m = parseToFrame(raw);
    expect(m).not.toBeNull();
    if (m === null || m.t !== "load") return;
    expect(Object.getPrototypeOf(m.scripts)).toBeNull();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(Object.keys(m.scripts).sort()).toEqual(["__proto__", "a", "constructor"]);
  });

  it("unknown extra properties are dropped, not passed on", () => {
    const m = parseToFrame({ t: "play", evil: "x" });
    expect(m).toEqual({ t: "play" });
    expect(parseFromFrame({ t: "ready", evil: 1 })).toEqual({ t: "ready" });
  });
});
