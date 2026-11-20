import { describe, expect, it } from "vitest";
import { applyAction, parseAction } from "./actions";
import type { Action } from "./actions";
import { dataDiff, keyName, resolveSwipe, resolveTap, screenBy, startRun } from "./run";
import type { CompileOf } from "./run";

const doc = {
  screens: [
    { id: "s1", name: "Home" },
    { id: "s2", name: "Cart Page" },
  ],
  data: { CART: 1 } as Record<string, string | number | boolean>,
};
const act = (s: string): Action => {
  const a = parseAction(s);
  if (!a) throw new Error("bad action " + s);
  return a;
};

describe("data actions", () => {
  it("toggles, increments a missing key and sets a boolean without mutating", () => {
    const run = startRun(doc);
    const t = applyAction(act("toggle-MENU"), run, doc);
    expect(t.run.data.MENU).toBe(true);
    expect(run.data.MENU).toBeUndefined();
    expect(applyAction(act("toggle-MENU"), t.run, doc).run.data.MENU).toBe(false);
    expect(applyAction(act("inc-N"), run, doc).run.data.N).toBe(1);
    expect(applyAction(act("dec-CART"), run, doc).run.data.CART).toBe(0);
    expect(applyAction(act("set-OPEN=true"), run, doc).run.data.OPEN).toBe(true);
    expect(doc.data).toEqual({ CART: 1 });
  });
});

describe("navigation", () => {
  it("goes to a screen, then back", () => {
    const run = startRun(doc);
    const go = applyAction(act("Cart Page"), run, doc, "up");
    expect(go.ok).toBe(true);
    expect(go.run).toMatchObject({ screenId: "s2", history: ["s1"], tr: "up", replay: 1 });
    expect(applyAction(act("Home"), run, doc).run.tr).toBe("push");
    const back = applyAction(act("back"), go.run, doc);
    expect(back.run).toMatchObject({ screenId: "s1", history: [], tr: "back" });
  });

  it("leaves the run unchanged for an unknown screen", () => {
    const run = startRun(doc);
    const r = applyAction(act('"Nowhere"'), run, doc);
    expect(r.ok).toBe(false);
    expect(r.run).toBe(run);
    expect(r.log).toBe("No screen called Nowhere");
  });

  it("starts on the given screen, else the first", () => {
    expect(startRun(doc, "s2").screenId).toBe("s2");
    expect(startRun(doc, "zzz").screenId).toBe("s1");
  });

  it("finds a screen by slug", () => {
    expect(screenBy(doc, "cart-page")?.id).toBe("s2");
    expect(screenBy(doc, '"home"')?.id).toBe("s1");
    expect(screenBy(doc, "nope")).toBeNull();
  });
});

describe("taps and swipes", () => {
  const meta = (o: Partial<ReturnType<NonNullable<CompileOf>> & object>) => ({
    click: [],
    delay: 0,
    tr: null,
    swipe: {},
    sens: {},
    ...o,
  });
  const table: Record<string, ReturnType<CompileOf>> = {
    leaf: meta({}),
    card: meta({ click: ["toggle-MENU", "Home"], delay: 200, tr: "fade" }),
    root: meta({ click: ["inc-X"] }),
    sw: meta({ swipe: { sl: "Cart Page" } }),
    sw5: meta({ swipe: { sr: "back" }, sens: { sr: 5 }, tr: null }),
  };
  const compileOf: CompileOf = (id) => table[id] ?? null;

  it("resolves a tap to the nearest ancestor with actions", () => {
    const r = resolveTap(["leaf", "card", "root"], compileOf);
    expect(r?.id).toBe("card");
    expect(r?.actions).toEqual([{ kind: "toggle", key: "MENU" }, { kind: "go", ref: "Home" }]);
    expect(r).toMatchObject({ delay: 200, tr: "fade" });
    expect(resolveTap(["leaf"], compileOf)).toBeNull();
  });

  it("ignores short drags and applies the sensitivity threshold", () => {
    expect(resolveSwipe(["leaf", "sw"], compileOf, -12, 0)).toBeNull();
    expect(resolveSwipe(["sw"], compileOf, -60, 5)).toBeNull();
    const ok = resolveSwipe(["leaf", "sw"], compileOf, -80, 5);
    expect(ok).toMatchObject({ id: "sw", dir: "sl", tr: "push", action: { kind: "go", ref: "Cart Page" } });
    expect(resolveSwipe(["sw5"], compileOf, 20, 0)).toBeNull();
    expect(resolveSwipe(["sw5"], compileOf, 24, 3)).toBeNull();
    expect(resolveSwipe(["sw5"], compileOf, 25, 3)).toMatchObject({ dir: "sr", tr: "back", action: { kind: "back" } });
  });
});

describe("dataDiff", () => {
  it("lists changed, added and removed keys", () => {
    expect(dataDiff({ A: 1, B: 2 }, { A: 1, B: 3, C: true }).sort()).toEqual(["B", "C"]);
    expect(dataDiff({ A: 1 }, {})).toEqual(["A"]);
  });
});

describe("keyName", () => {
  it("maps keyboard keys to token names", () => {
    expect(keyName("Escape")).toBe("esc");
    expect(keyName("ArrowLeft")).toBe("left");
    expect(keyName("K")).toBe("k");
    expect(keyName("F5")).toBeNull();
  });
});
