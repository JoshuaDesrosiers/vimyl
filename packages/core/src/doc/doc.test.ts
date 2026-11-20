import { describe, expect, it } from "vitest";
import { commitBar } from "../cmd/bar";
import { runPipeline } from "../cmd/commands";
import { valid } from "../lang/validate";
import { deserialize, serialize } from "./persist";
import { find, newState } from "./model";
import type { EditorState } from "./model";
import { matchSel } from "./select";
import { env, scopeCSS } from "./user";

const run = (s: EditorState, line: string) => runPipeline(s, line);

describe("edit bar", () => {
  it("replaces classes before > and builds what follows as children", () => {
    const s0 = newState();
    const id = matchSel(s0.doc, "g2")[0] as string;
    const r = commitBar({ ...s0, sel: id }, "edit", "col gap-2 > lip3 + btn \"Go\"");
    const f = find(r.state.doc, id);
    expect(f?.node.t).toEqual(["col", "gap-2"]);
    expect(f?.node.k).toHaveLength(6);
    expect(f?.node.k[5]?.t).toEqual(["btn", '"Go"']);
    expect(r.state.undo).toHaveLength(1);
    expect(s0.doc.uid).toBeLessThan(r.state.doc.uid);
  });
});

describe(":sel and :add", () => {
  it("selects every chip and adds r-md to each", () => {
    const r = run(newState(), ":sel chip | add r-md");
    expect(r.ok).toBe(true);
    expect(r.state.multi.length).toBeGreaterThan(1);
    for (const id of r.state.multi) expect(find(r.state.doc, id)?.node.t).toContain("r-md");
  });
});

describe("screens", () => {
  it(":new tablet goes to the right of the others", () => {
    const s0 = newState();
    const right = Math.max(...s0.doc.screens.map((s) => s.x + s.w + 96));
    const r = run(s0, ":new tablet");
    const sc = r.state.doc.screens[3];
    expect(sc).toMatchObject({ dev: "tablet", w: 820, h: 1180, x: right, y: 40, name: "Tablet 4" });
    expect(r.effects).toContainEqual({ kind: "fit" });
    expect(r.state.sel).toBe(sc?.root.id);
  });

  it(":size 500x900 makes the screen mobile", () => {
    const r = run(newState(), ":new tablet | size 500x900");
    expect(r.state.doc.screens[3]).toMatchObject({ w: 500, h: 900, dev: "mobile" });
  });

  it(":drop refuses the last screen", () => {
    const r = run(newState(), ":drop | drop");
    expect(r.state.doc.screens).toHaveLength(1);
    const last = run(r.state, ":drop");
    expect(last.ok).toBe(false);
    expect(last.logs[0]).toEqual({ text: "keep at least one screen", tone: "err" });
    expect(last.state.doc.screens).toHaveLength(1);
  });
});

describe("your vocabulary", () => {
  it(":def with a bad class fails; a good one becomes valid", () => {
    const s0 = newState();
    const bad = run(s0, ":def hero-card col nonsense-class");
    expect(bad.ok).toBe(false);
    expect(bad.logs[0]?.text).toBe("not classes: nonsense-class");
    expect(valid("hero-card", env(s0))).toBe(false);
    const good = run(s0, ":def hero-card col gap-4 p-6");
    expect(good.ok).toBe(true);
    expect(valid("hero-card", env(good.state))).toBe(true);
    expect(run(good.state, ":def btn col").logs[0]?.text).toBe("btn is already a class");
  });

  it(":mk bundles the style classes and keeps content", () => {
    const s0 = newState();
    const id = matchSel(s0.doc, "g2")[0] as string;
    const s1 = commitBar({ ...s0, sel: id }, "edit", 'col gap-3 p-4 "Hi" click-back').state;
    const r = run(s1, ":mk box");
    expect(r.ok).toBe(true);
    expect(r.state.doc.user.pats["box"]).toBe("col gap-3 p-4");
    expect(find(r.state.doc, id)?.node.t).toEqual(["box", '"Hi"', "click-back"]);
  });

  it("scopeCSS scopes classes and leaves keyframes alone", () => {
    const r = scopeCSS(".wheel{animation:spin 2s linear infinite}@keyframes spin{from{opacity:0}to{opacity:1}}");
    expect(r.css).toBe(
      ":is(#world,#pStage) .dev .u-wheel{animation:spin 2s linear infinite}@keyframes spin{from{opacity:0}to{opacity:1}}",
    );
    expect([...r.classes]).toEqual(["wheel"]);
  });
});

describe("save and load", () => {
  it("round-trips a document", () => {
    const s = run(newState(), ":def hero-card col gap-4 p-6 | path wave2 M0 50 L100 50 | set CART=5").state;
    const back = deserialize(serialize(s.doc));
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.doc).toEqual(s.doc);
  });

  it("reads a reference save with no v, no x/y, and extra fields", () => {
    const legacy = {
      screens: [
        { id: "e1", name: "A", dev: "mobile", w: 390, h: 844, root: { id: "e2", t: ["screen"], k: [{ id: "e9", t: ["btn"], k: [] }] } },
        { id: "e3", name: "B", dev: "tablet", w: 820, h: 1180, root: { id: "e4", t: ["screen"], k: [] } },
      ],
      data: { A: 1 },
      theme: "ember",
      uid: 4,
      brand: {},
      assets: { logo: "x" },
    };
    const r = deserialize(JSON.stringify(legacy));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.screens.map((s) => [s.x, s.y])).toEqual([[40, 40], [526, 40]]);
    expect(r.doc.theme).toBe("ember");
    expect(r.doc.uid).toBe(9);
    expect(r.doc.user).toEqual({ pats: {}, kits: {}, css: "" });
    expect(r.doc.style).toEqual({ round: 1, btn: "pill", card: 20, field: 12 });
    expect(deserialize("nope")).toMatchObject({ ok: false });
    expect(deserialize("{}")).toMatchObject({ ok: false });
  });
});
