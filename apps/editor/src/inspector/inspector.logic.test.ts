import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyOps } from "../model/ops";
import { TEST_REGISTRY, hudFile } from "../model/test-ops";
import { componentAt } from "../model/tree";
import { asItems, itemDefault, itemSchemaOf, stepOf, textValue, withAppended, withItem, withoutItem } from "./field-values";
import { canMove, copyValues, enabledOps, fieldValue, isChanged, moveOps, pasteOps, removeOps, resetOps, setFieldOps, sharedComponents, sharedValue } from "./multi";
import { PHYSICS_DEFAULTS, artboardOf, effectivePhysics, planArtboard, planPhysics } from "./artboard-ops";
import { PALETTE_PRESETS, bindText, parseBind, presetFor, setAxisOps, setTextOps, sharedAxis, sharedText, swatchesOf } from "./node-props";
import { constrain, formatNumber, parseNumber, scrubValue, stepValue, tidy } from "./scrub";
import { findNode } from "../model/tree";

const ctx = { registry: TEST_REGISTRY };

describe("number editing", () => {
  it("parseNumber accepts plain decimals only", () => {
    expect(parseNumber(" -1.5 ")).toBe(-1.5);
    expect(parseNumber(".5")).toBe(0.5);
    expect(parseNumber("12.")).toBe(12);
    for (const bad of ["", " ", "abc", "1e3", "NaN", "Infinity", "1,5", "--1", "1 2", "0x10"]) expect(parseNumber(bad)).toBeNull();
  });

  it("property: constrain always lands inside the range, whole for int", () => {
    fc.assert(
      fc.property(fc.double({ noNaN: false }), fc.integer({ min: -100, max: 0 }), fc.integer({ min: 1, max: 100 }), fc.boolean(), (v, min, max, int) => {
        const n = constrain(v, { min, max, int });
        expect(n).toBeGreaterThanOrEqual(min);
        expect(n).toBeLessThanOrEqual(max);
        if (int) expect(Number.isInteger(n)).toBe(true);
      }),
    );
  });

  it("property: scrubbing and stepping never leave the range and never produce float noise", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: -500, max: 500 }), fc.constantFrom(0.01, 0.1, 0.5, 1, 5), fc.boolean(), fc.boolean(), (start, dx, step, coarse, fine) => {
        const rules = { min: 0, max: 100, step };
        const v = scrubValue(start, dx, rules, { coarse, fine });
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
        expect(tidy(v)).toBe(v);
        const s = stepValue(start, 1, rules, coarse);
        expect(s).toBeGreaterThanOrEqual(start);
        expect(s).toBeLessThanOrEqual(100);
      }),
    );
    expect(scrubValue(50, 10, { step: 0.1 })).toBe(51);
    expect(scrubValue(50, 10, { step: 1 }, { fine: true })).toBe(51);
    expect(scrubValue(50, 10, { step: 1 }, { coarse: true })).toBe(150);
    expect(stepValue(0.1, 1, { step: 0.2 })).toBe(0.3);
  });

  it("formats without float noise and without negative zero", () => {
    expect(formatNumber(0.1 + 0.2)).toBe("0.3");
    expect(formatNumber(-0)).toBe("0");
    expect(formatNumber(48)).toBe("48");
    expect(formatNumber(Number.NaN)).toBe("");
  });

  it("picks a step from the schema", () => {
    expect(stepOf({ key: "a", type: "number", default: { t: "num", v: 48 } })).toBe(1);
    expect(stepOf({ key: "a", type: "number", default: { t: "num", v: 0.18 } })).toBe(0.01);
    expect(stepOf({ key: "a", type: "number", min: 0, max: 1, default: { t: "num", v: 1 } })).toBe(0.01);
    expect(stepOf({ key: "a", type: "number", step: 5, default: { t: "num", v: 1 } })).toBe(5);
    expect(stepOf({ key: "a", type: "int", default: { t: "num", v: 1 } })).toBe(1);
  });
});

describe("lists", () => {
  it("add, edit and remove items", () => {
    let l = { t: "list" as const, items: [] as ReturnType<typeof itemDefault>[] };
    l = withAppended(l, itemDefault("number")) as typeof l;
    l = withAppended(l, { t: "num", v: 3 }) as typeof l;
    l = withItem(l, 0, { t: "num", v: 9 }) as typeof l;
    expect(asItems(l)).toEqual([{ t: "num", v: 9 }, { t: "num", v: 3 }]);
    l = withoutItem(l, 0) as typeof l;
    expect(asItems(l)).toEqual([{ t: "num", v: 3 }]);
    expect(itemSchemaOf({ key: "path", type: "list", of: "number", min: 0, default: l }, 2)).toMatchObject({ key: "path[2]", type: "number", min: 0 });
    expect(textValue("node", "a")).toEqual({ t: "ident", v: "a" });
    expect(textValue("asset", "a")).toEqual({ t: "str", v: "a" });
  });
});

describe("multi-selection", () => {
  const f = hudFile();
  const ghost = { owner: "Hud", id: "ghost" };
  const floor = { owner: "Hud", id: "floor" };

  it("shows only the components every target has, once, in the first target's order", () => {
    const s = sharedComponents(f, [ghost, floor]);
    expect(s.map((c) => c.type)).toEqual(["RigidBody", "BoxCollider"]);
    expect(sharedComponents(f, [ghost]).map((c) => c.type)).toEqual(["PlayerController", "RigidBody", "BoxCollider", "HitFlash"]);
    expect(sharedComponents(f, [])).toEqual([]);
    expect(sharedComponents(f, [ghost, { owner: "Hud", id: "nope" }])).toEqual([]);
    expect(sharedComponents(f, [{ owner: "Gem", id: null }]).map((c) => c.type)).toContain("Pickup");
  });

  it("reports mixed values and writes an edit to every target", () => {
    const s = sharedComponents(f, [ghost, floor]).find((c) => c.type === "RigidBody")!;
    const body = TEST_REGISTRY.get("RigidBody")!.fields.find((x) => x.key === "body")!;
    const grav = TEST_REGISTRY.get("RigidBody")!.fields.find((x) => x.key === "gravityScale")!;
    expect(sharedValue(s, body).mixed).toBe(true);
    expect(sharedValue(s, grav).mixed).toBe(false);
    const r = applyOps(f, setFieldOps(s, body, { t: "ident", v: "kinematic" }), ctx)!;
    const after = sharedComponents(r.file, [ghost, floor]).find((c) => c.type === "RigidBody")!;
    expect(sharedValue(after, body)).toEqual({ value: { t: "ident", v: "kinematic" }, mixed: false });
    expect(isChanged(after, body)).toBe(true);
    expect(applyOps(r.file, r.inverse, ctx)!.file).toEqual(f);
  });

  it("an edit equal to the default clears the field instead of writing it", () => {
    const s = sharedComponents(f, [floor]).find((c) => c.type === "BoxCollider")!;
    const friction = TEST_REGISTRY.get("BoxCollider")!.fields.find((x) => x.key === "friction")!;
    expect(isChanged(s, friction)).toBe(true);
    const r = applyOps(f, setFieldOps(s, friction, friction.default), ctx)!;
    expect(componentAt(r.file, { owner: "Hud", id: "floor", index: 1 })!.fields.map((x) => x.key)).toEqual(["width", "height"]);
    expect(fieldValue(componentAt(r.file, { owner: "Hud", id: "floor", index: 1 })!, friction)).toEqual(friction.default);
  });

  it("enable, reset, remove, move, copy and paste work on every target at once", () => {
    const s = sharedComponents(f, [ghost, floor]).find((c) => c.type === "BoxCollider")!;
    const off = applyOps(f, enabledOps(s, false), ctx)!.file;
    expect(sharedComponents(off, [ghost, floor]).find((c) => c.type === "BoxCollider")!.comps.every((c) => c.disabled)).toBe(true);
    const keys = TEST_REGISTRY.get("BoxCollider")!.fields.map((x) => x.key);
    const reset = applyOps(f, resetOps(s, keys), ctx)!.file;
    expect(sharedComponents(reset, [ghost, floor]).find((c) => c.type === "BoxCollider")!.comps.every((c) => c.fields.length === 0)).toBe(true);
    const gone = applyOps(f, removeOps(s), ctx)!.file;
    expect(sharedComponents(gone, [ghost, floor]).map((c) => c.type)).toEqual(["RigidBody"]);
    expect(canMove(f, s, -1)).toBe(true);
    expect(canMove(f, sharedComponents(f, [floor]).find((c) => c.type === "RigidBody")!, -1)).toBe(false);
    const moved = applyOps(f, moveOps(f, s, -1), ctx)!.file;
    expect(sharedComponents(moved, [ghost]).map((c) => c.type).slice(0, 3)).toEqual(["PlayerController", "BoxCollider", "RigidBody"]);
    const clip = copyValues(sharedComponents(f, [floor]).find((c) => c.type === "BoxCollider")!);
    const pasted = applyOps(f, pasteOps(sharedComponents(f, [ghost]).find((c) => c.type === "BoxCollider")!, clip), ctx)!.file;
    expect(componentAt(pasted, { owner: "Hud", id: "ghost", index: 2 })!.fields.map((x) => x.key)).toEqual(["width", "height", "friction"]);
    expect(pasteOps(sharedComponents(f, [ghost]).find((c) => c.type === "RigidBody")!, clip)).toEqual([]);
  });
});

describe("node properties", () => {
  const f = hudFile();
  const board = "Hud";
  const nodes = (...ids: string[]) => ids.map((id) => findNode(f, { owner: board, id })!);

  it("shares axes, marking differing ones mixed, and edits one axis only", () => {
    const n = nodes("ghost", "moon");
    expect(sharedAxis(n, "at", 0)).toBeNull();
    expect(sharedAxis(nodes("ghost"), "at", 0)).toBe(10);
    expect(sharedAxis(nodes("ghost"), "at", 1)).toBe(42);
    const r = applyOps(f, setAxisOps(board, n, "at", 0, 20), ctx)!.file;
    expect(findNode(r, { owner: board, id: "ghost" })!.props.at).toEqual({ t: "vec", x: 20, y: 42 });
    expect(findNode(r, { owner: board, id: "moon" })!.props.at).toEqual({ t: "vec", x: 20, y: 6 });
  });

  it("text properties: shared, set, and cleared for optional ones", () => {
    const n = nodes("hp_label", "score");
    expect(sharedText(n, "color")).toBeNull();
    const r = applyOps(f, setTextOps(board, n, "color", "char", "r"), ctx)!.file;
    expect(sharedText([findNode(r, { owner: board, id: "score" })!, findNode(r, { owner: board, id: "hp_label" })!], "color")).toBe("r");
    const cleared = applyOps(r, setTextOps(board, n, "color", "char", ""), ctx)!.file;
    expect(findNode(cleared, { owner: board, id: "hp_label" })!.props.color).toBeUndefined();
    const t = applyOps(f, setTextOps(board, nodes("hp_label"), "text", "str", "LIFE"), ctx)!.file;
    expect(findNode(t, { owner: board, id: "hp_label" })!.props.text).toEqual({ t: "str", v: "LIFE" });
  });

  it("parses binding expressions with the real grammar", () => {
    const ok = parseBind("progress", "Player.hp / 100");
    expect(ok.ok).toBe(true);
    expect(bindText(findNode(f, { owner: board, id: "hp_fill" })!)).toBe("Player.hp / 100");
    expect(parseBind("text", '"SCORE {Player.score}"').ok).toBe(true);
    const bad = parseBind("progress", "Player.hp /");
    expect(bad.ok).toBe(false);
    expect(parseBind("text", "").ok).toBe(false);
    fc.assert(fc.property(fc.string({ maxLength: 40 }), (s) => void parseBind("text", s)), { numRuns: 200 });
  });

  it("palette: swatches of the active palette, and presets for every palette of the file", () => {
    const sw = swatchesOf(f);
    expect(sw[0]).toEqual({ char: ".", color: null });
    expect(sw.find((s) => s.char === "k")!.color).toBe("#1a1c2c");
    const p = presetFor(f, "dusk")!;
    expect(p.sweetie!.k).toBe("#120e1e");
    expect(p.sweetie!["."]).toBeUndefined();
    expect(presetFor(f, "nope")).toBeNull();
    expect(PALETTE_PRESETS.map((x) => x.name)).toEqual(["dusk", "swamp", "moss_mono"]);
  });
});

describe("artboard settings", () => {
  const f = hudFile();
  it("changes size, background and label, never below 1 pixel", () => {
    const r = applyOps(f, [planArtboard(f, "Hud", { width: 128, height: 0, bg: "s", label: "" })!], ctx)!.file;
    const b = artboardOf(r, "Hud")!.board;
    expect([b.width, b.height, b.bg, b.label]).toEqual([128, 1, "s", null]);
    expect(planArtboard(f, "Hud", { width: 96 })).toBeNull();
    expect(planArtboard(f, "Nope", { width: 1 })).toBeNull();
  });

  it("physics settings equal to the defaults are not written, and an empty block disappears", () => {
    expect(effectivePhysics(artboardOf(f, "Hud")!.board)).toMatchObject({ gravityY: 300, scale: 16, rate: 60 });
    const a = applyOps(f, [planPhysics(f, "Hud", { gravity: { x: 0, y: 500 }, rate: 120, layers: ["default", "player"], deterministic: true })!], ctx)!.file;
    const p = artboardOf(a, "Hud")!.board.physics!;
    expect([p.gravity, p.rate, p.layers, p.deterministic, p.scale]).toEqual([{ x: 0, y: 500 }, 120, ["default", "player"], true, 16]);
    const b = applyOps(a, [planPhysics(a, "Hud", { gravity: { x: 0, y: PHYSICS_DEFAULTS.gravityY }, scale: 16, rate: 60, layers: ["default"], deterministic: false })!], ctx)!.file;
    expect(artboardOf(b, "Hud")!.board.physics).toBeNull();
    expect(planPhysics(f, "Hud", { rate: 60 })).toBeNull();
  });
});
