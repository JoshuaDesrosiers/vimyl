import { describe, expect, it } from "vitest";
import { commitBar } from "../cmd/bar";
import { runPipeline } from "../cmd/commands";
import { normalKey } from "../cmd/keys";
import { valid } from "../lang/validate";
import { deserialize, serialize } from "./persist";
import { fernwayDoc, find, newState, sampleDoc, walk } from "./model";
import type { EditorState } from "./model";
import { matchSel } from "./select";
import { insert, moveNode } from "./tree";
import { undo } from "./history";
import { env, scopeCSS } from "./user";

const fern = () => newState(fernwayDoc());
const run = (s: EditorState, line: string) => runPipeline(s, line);

describe("edit bar", () => {
  it("replaces classes before > and builds what follows as children", () => {
    const s0 = fern();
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
    const r = run(fern(), ":sel chip | add r-md");
    expect(r.ok).toBe(true);
    expect(r.state.multi.length).toBeGreaterThan(1);
    for (const id of r.state.multi) expect(find(r.state.doc, id)?.node.t).toContain("r-md");
  });
});

describe("screens", () => {
  it(":new tablet goes to the right of the others", () => {
    const s0 = fern();
    const right = Math.max(...s0.doc.screens.map((s) => s.x + s.w + 96));
    const r = run(s0, ":new tablet");
    const sc = r.state.doc.screens[3];
    expect(sc).toMatchObject({ dev: "tablet", w: 820, h: 1180, x: right, y: 40, name: "Tablet 4" });
    expect(r.effects).toContainEqual({ kind: "fit" });
    expect(r.state.sel).toBe(sc?.root.id);
  });

  it(":size 500x900 makes the screen mobile", () => {
    const r = run(fern(), ":new tablet | size 500x900");
    expect(r.state.doc.screens[3]).toMatchObject({ w: 500, h: 900, dev: "mobile" });
  });

  it(":drop deletes the last screen too, leaving screens: []", () => {
    const r = run(fern(), ":drop | drop | drop");
    expect(r.ok).toBe(true);
    expect(r.state.doc.screens).toEqual([]);
    expect(r.state.sel).toBeNull();
  });
});

describe("art sample", () => {
  it("every class in sampleDoc() is valid under its own env", () => {
    const s = newState(sampleDoc());
    const e = env(s);
    const bad: string[] = [];
    walk(s.doc, (n) => n.t.forEach((t) => valid(t, e) || bad.push(t)));
    expect(bad).toEqual([]);
    expect(s.doc.screens[0]).toMatchObject({ name: "Studio", dev: "desktop", w: 1280, h: 800, x: 40, y: 40 });
  });
});

describe("documents with no screens", () => {
  const empty = (): EditorState => run(fern(), ":drop | drop | drop").state;

  it(":run, j and Tab on an empty document do not throw", () => {
    const s = empty();
    const r = run(s, ":run");
    expect(r.ok).toBe(false);
    expect(r.logs[0]?.text).toBe("add a screen first: :new phone");
    expect(() => normalKey(s, { key: "j" })).not.toThrow();
    expect(() => normalKey(s, { key: "Tab" })).not.toThrow();
    expect(commitBar(s, "child", "btn").ok).toBe(false);
    expect(deserialize(serialize(s.doc)).ok).toBe(true);
  });

  it(":new phone then works, and u brings the dropped screen back", () => {
    const s = empty();
    const r = run(s, ":new phone");
    expect(r.ok).toBe(true);
    expect(r.state.doc.screens[0]).toMatchObject({ x: 40, y: 40 });
    expect(r.state.sel).toBe(r.state.doc.screens[0]?.root.id);
    const back = normalKey(s, { key: "u" }).state;
    expect(back.doc.screens).toHaveLength(1);
  });
});

describe("your vocabulary", () => {
  it(":def with a bad class fails; a good one becomes valid", () => {
    const s0 = fern();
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
    const s0 = fern();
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
    const s = run(fern(), ":def hero-card col gap-4 p-6 | path wave2 M0 50 L100 50 | set CART=5").state;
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

describe("moveNode", () => {
  /** A fresh `col` with three children, the last holding one child, returned with their ids. */
  const boxed = () => {
    const r = insert(fern(), "inside", "col > x1 + x2 + x3 > z1");
    const box = find(r.state.doc, r.state.sel)!.node;
    return { s: r.state, box: box.id, kids: box.k.map((n) => n.id) };
  };
  const order = (s: EditorState, id: string) => find(s.doc, id)!.node.k.map((n) => n.t[0]);

  it("moving the first sibling after the third gives 2, 3, 1", () => {
    const { s, box, kids } = boxed();
    const r = moveNode(s, kids[0]!, kids[2]!, "after");
    expect(r.ok).toBe(true);
    expect(order(r.state, box).slice(0, 3)).toEqual(["x2", "x3", "x1"]);
    expect(r.state.sel).toBe(kids[0]);
    expect(s.doc.screens).toEqual(boxed().s.doc.screens);
  });

  it("moving inside another element, then u, restores the tree", () => {
    const { s, box, kids } = boxed();
    const before = order(s, box);
    const r = moveNode(s, kids[0]!, kids[1]!, "inside");
    expect(r.ok).toBe(true);
    expect(find(r.state.doc, kids[1]!)!.node.k.map((n) => n.id)).toEqual([kids[0]]);
    expect(r.state.undo).toHaveLength(s.undo.length + 1);
    expect(order(undo(r.state).state, box)).toEqual(before);
  });

  it("moving into its own child fails", () => {
    const { s, box, kids } = boxed();
    const inner = find(s.doc, kids[2]!)!.node.k[0]!.id;
    const r = moveNode(s, box, inner, "inside");
    expect(r.ok).toBe(false);
    expect(r.state).toBe(s);
  });
});

describe("screen url save", () => {
  it("keeps the url through serialize and deserialize", () => {
    const back = deserialize(serialize(sampleDoc()));
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.doc.screens[0]?.url).toBe("sketchbook.app/gallery");
  });
});
