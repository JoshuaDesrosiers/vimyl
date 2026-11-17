import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { listKey, splitterDrag, splitterKey } from "./controls-nav";
import { Typeahead, isTypeaheadKey, parentIndex, scrollToRow, siblingsToExpand, treeKey, virtualWindow, type NavRow } from "./tree-nav";

/** A random tree flattened in display order, with arbitrary expanded flags (rows of collapsed parents are omitted). */
const rowsArb = fc
  .array(fc.record({ up: fc.nat(2), expanded: fc.boolean(), leaf: fc.boolean() }), { minLength: 1, maxLength: 40 })
  .map((specs) => {
    const rows: NavRow[] = [];
    let depth = 0;
    let hiddenBelow = Infinity;
    specs.forEach((s, i) => {
      depth = i === 0 ? 0 : Math.max(0, Math.min(rows.length === 0 ? 0 : (rows[rows.length - 1]!.depth + 1), depth + 1 - s.up));
      if (depth >= hiddenBelow) return;
      hiddenBelow = Infinity;
      const expandable = !s.leaf;
      rows.push({ id: `r${i}`, depth, expandable, expanded: expandable && s.expanded, label: `row ${i}` });
      if (expandable && !s.expanded) hiddenBelow = depth + 1;
    });
    return rows;
  });

describe("treeKey", () => {
  it("every key leads to a row that exists, or to nothing", () => {
    fc.assert(
      fc.property(rowsArb, fc.nat(60), fc.constantFrom("ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", " ", "x"), fc.boolean(), (rows, at, key, shift) => {
        const a = treeKey(rows, at % rows.length, key, shift);
        const ids = new Set(rows.map((r) => r.id));
        if (a.kind === "focus" || a.kind === "toggle" || a.kind === "activate") expect(ids.has(a.id)).toBe(true);
      }),
    );
  });

  it("ArrowDown then ArrowUp returns to the same row", () => {
    fc.assert(
      fc.property(rowsArb, fc.nat(60), (rows, at) => {
        const i = at % rows.length;
        const down = treeKey(rows, i, "ArrowDown", false);
        if (down.kind !== "focus") return;
        const j = rows.findIndex((r) => r.id === down.id);
        const up = treeKey(rows, j, "ArrowUp", false);
        expect(up).toEqual({ kind: "focus", id: rows[i]!.id, extend: false });
      }),
    );
  });

  it("Left on a row that is not expanded goes to its parent, which is shallower", () => {
    fc.assert(
      fc.property(rowsArb, fc.nat(60), (rows, at) => {
        const i = at % rows.length;
        const a = treeKey(rows, i, "ArrowLeft", false);
        if (a.kind !== "focus") return;
        const p = rows.findIndex((r) => r.id === a.id);
        expect(p).toBeLessThan(i);
        expect(rows[p]!.depth).toBeLessThan(rows[i]!.depth);
        expect(parentIndex(rows, i)).toBe(p);
      }),
    );
  });

  it("Right expands a collapsed row, and enters an expanded one", () => {
    const rows: NavRow[] = [
      { id: "a", depth: 0, expandable: true, expanded: false, label: "a" },
      { id: "b", depth: 0, expandable: true, expanded: true, label: "b" },
      { id: "c", depth: 1, expandable: false, expanded: false, label: "c" },
    ];
    expect(treeKey(rows, 0, "ArrowRight", false)).toEqual({ kind: "toggle", id: "a", expand: true });
    expect(treeKey(rows, 1, "ArrowRight", false)).toEqual({ kind: "focus", id: "c", extend: false });
    expect(treeKey(rows, 1, "ArrowLeft", false)).toEqual({ kind: "toggle", id: "b", expand: false });
    expect(treeKey(rows, 2, "ArrowLeft", false)).toEqual({ kind: "focus", id: "b", extend: false });
    expect(treeKey(rows, 2, "ArrowRight", false)).toEqual({ kind: "none" });
    expect(treeKey(rows, 0, "a", false, true)).toEqual({ kind: "selectAll" });
    expect(siblingsToExpand(rows, 1)).toEqual(["a"]);
  });

  it("an empty tree has nothing to do", () => {
    expect(treeKey([], 0, "ArrowDown", false)).toEqual({ kind: "none" });
  });
});

describe("Typeahead", () => {
  const labels = ["camera main", "rect floor", "sprite ghost", "group entities", "sprite gem"];
  it("finds the next row that starts with the typed text", () => {
    const t = new Typeahead();
    expect(t.type("s", 0, labels, 0)).toBe(2);
    expect(t.type("s", 2, labels, 1000)).toBe(4);
    expect(t.type("s", 4, labels, 2000)).toBe(2);
  });
  it("joins characters typed in quick succession", () => {
    const t = new Typeahead();
    t.type("s", 0, labels, 0);
    expect(t.type("p", 2, labels, 100)).toBe(2);
    expect(t.type("r", 2, labels, 200)).toBe(2);
    t.reset();
    expect(t.type("z", 0, labels, 300)).toBe(-1);
  });
  it("only printable keys without modifiers count", () => {
    expect(isTypeaheadKey({ key: "a", ctrlKey: false, altKey: false, metaKey: false })).toBe(true);
    expect(isTypeaheadKey({ key: "a", ctrlKey: true, altKey: false, metaKey: false })).toBe(false);
    expect(isTypeaheadKey({ key: "ArrowUp", ctrlKey: false, altKey: false, metaKey: false })).toBe(false);
    expect(isTypeaheadKey({ key: " ", ctrlKey: false, altKey: false, metaKey: false })).toBe(false);
  });
});

describe("virtualWindow", () => {
  it("always covers the visible rows and never leaves the list", () => {
    fc.assert(
      fc.property(fc.nat(5000), fc.integer({ min: 8, max: 40 }), fc.nat(200000), fc.integer({ min: 1, max: 2000 }), (total, rowH, scroll, viewport) => {
        const { start, end } = virtualWindow(total, rowH, scroll, viewport);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(end).toBeLessThanOrEqual(total);
        expect(start).toBeLessThanOrEqual(end);
        const firstVisible = Math.floor(scroll / rowH);
        const lastVisible = Math.min(total - 1, Math.ceil((scroll + viewport) / rowH) - 1);
        if (firstVisible < total) {
          expect(start).toBeLessThanOrEqual(firstVisible);
          expect(end).toBeGreaterThan(Math.min(lastVisible, total - 1));
        }
      }),
    );
  });
  it("scrollToRow keeps a row inside the viewport", () => {
    fc.assert(
      fc.property(fc.nat(1000), fc.nat(30000), fc.integer({ min: 24, max: 600 }), (index, scroll, viewport) => {
        const s = scrollToRow(index, 24, scroll, viewport);
        expect(index * 24).toBeGreaterThanOrEqual(s);
        expect(index * 24 + 24).toBeLessThanOrEqual(s + viewport);
      }),
    );
  });
});

describe("splitters and lists", () => {
  it("a splitter value stays inside its limits for any key sequence", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("ArrowLeft", "ArrowRight", "Home", "End", "ArrowUp", "ArrowDown", "x"), { maxLength: 50 }), fc.boolean(), fc.boolean(), (keys, shift, invert) => {
        let v = 264;
        for (const k of keys) v = splitterKey(k, v, 160, 480, 8, shift, invert) ?? v;
        expect(v).toBeGreaterThanOrEqual(160);
        expect(v).toBeLessThanOrEqual(480);
      }),
    );
    expect(splitterKey("ArrowRight", 264, 160, 480, 8, false)).toBe(272);
    expect(splitterKey("ArrowRight", 264, 160, 480, 8, true)).toBe(296);
    expect(splitterKey("ArrowRight", 264, 160, 480, 8, false, true)).toBe(256);
    expect(splitterKey("q", 264, 160, 480, 8, false)).toBeNull();
  });
  it("dragging snaps to whole pixels inside the limits", () => {
    fc.assert(fc.property(fc.double({ min: -2000, max: 2000, noNaN: true }), fc.boolean(), (d, invert) => {
      const v = splitterDrag(264, d, 160, 480, invert);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(160);
      expect(v).toBeLessThanOrEqual(480);
    }));
  });
  it("list keys wrap", () => {
    expect(listKey("ArrowDown", 2, 3)).toBe(0);
    expect(listKey("ArrowUp", 0, 3)).toBe(2);
    expect(listKey("ArrowRight", 0, 3, "horizontal")).toBe(1);
    expect(listKey("Home", 2, 3)).toBe(0);
    expect(listKey("End", 0, 3)).toBe(2);
    expect(listKey("x", 0, 3)).toBe(-1);
    expect(listKey("ArrowDown", 0, 0)).toBe(-1);
  });
});
