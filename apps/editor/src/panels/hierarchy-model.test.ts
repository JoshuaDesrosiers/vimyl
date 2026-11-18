import fc from "fast-check";
import { print } from "@griddle/lang";
import { describe, expect, it } from "vitest";
import { applyOps, type Op } from "../model/ops";
import { TEST_REGISTRY, hudFile } from "../model/test-ops";
import { allNodeIds, findNode, findOwner, rootsOf, walk } from "../model/tree";
import {
  ROOT_ID,
  cannotAdd,
  countNodes,
  dropPosition,
  flattenRows,
  frameCount,
  nodeGlyph,
  planAddNode,
  planCreatePrefab,
  planDelete,
  planDuplicate,
  planKeyMove,
  planMove,
  topmost,
  validateNodeId,
} from "./hierarchy-model";

const ctx = { registry: TEST_REGISTRY };
const ids = (file: ReturnType<typeof hudFile>, owner = "Hud"): string[] => {
  const out: string[] = [];
  walk(rootsOf(findOwner(file, owner)!), (n) => out.push(n.id));
  return out;
};

describe("flattenRows", () => {
  it("lists the root row and every node in document order with depth and ARIA positions", () => {
    const f = hudFile();
    const rows = flattenRows(f, "Hud", new Set());
    expect(rows[0]!.id).toBe(ROOT_ID);
    expect(rows.slice(1).map((r) => r.id)).toEqual(ids(f));
    const ghost = rows.find((r) => r.id === "ghost")!;
    expect(ghost.depth).toBe(1);
    expect(ghost.parent).toBe(ROOT_ID);
    expect(ghost.setSize).toBe(rootsOf(findOwner(f, "Hud")!).length);
    const message = rows.find((r) => r.id === "message")!;
    expect(message.depth).toBe(2);
    expect(message.parent).toBe("dialog");
    expect(countNodes(f, "Hud")).toBe(rows.length - 1);
  });

  it("collapsed nodes hide their descendants and report expanded=false", () => {
    const f = hudFile();
    const rows = flattenRows(f, "Hud", new Set(["dialog", "hp_bar"]));
    expect(rows.find((r) => r.id === "message")).toBeUndefined();
    expect(rows.find((r) => r.id === "hp_fill")).toBeUndefined();
    expect(rows.find((r) => r.id === "dialog")).toMatchObject({ expandable: true, expanded: false });
    expect(rows.find((r) => r.id === "ghost")).toMatchObject({ expandable: false, expanded: false });
    expect(flattenRows(f, "Nope", new Set())).toEqual([]);
  });

  it("the artboard row collapses too, hiding every node", () => {
    const f = hudFile();
    expect(flattenRows(f, "Hud", new Set())[0]).toMatchObject({ kind: "root", expandable: true, expanded: true });
    const rows = flattenRows(f, "Hud", new Set([ROOT_ID]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "root", expandable: true, expanded: false });
  });

  it("describes node types and sprite frames", () => {
    const f = hudFile();
    expect(nodeGlyph("nineslice")).toBe("N");
    expect(frameCount(f, findNode(f, { owner: "Hud", id: "ghost" })!)).toBe(2);
    expect(frameCount(f, findNode(f, { owner: "Hud", id: "floor" })!)).toBe(1);
  });
});

describe("planMove", () => {
  it("drops before, after and into", () => {
    const f = hudFile();
    const apply = (ops: Op[] | null) => applyOps(f, ops!, ctx)!.file;
    const after = apply(planMove(f, "Hud", ["ghost"], "floor", "before"));
    expect(ids(after).indexOf("ghost")).toBe(ids(after).indexOf("floor") - 1);
    const into = apply(planMove(f, "Hud", ["ghost"], "entities", "into"));
    expect(findNode(into, { owner: "Hud", id: "entities" })!.children.map((c) => c.id)).toEqual(["ghost"]);
    const atEnd = apply(planMove(f, "Hud", ["floor"], ROOT_ID, "into"));
    const roots = rootsOf(findOwner(atEnd, "Hud")!);
    expect(roots[roots.length - 1]!.id).toBe("floor");
  });

  it("refuses a drop into itself or a descendant, onto the root before/after, and a no-op", () => {
    const f = hudFile();
    expect(planMove(f, "Hud", ["dialog"], "message", "into")).toBeNull();
    expect(planMove(f, "Hud", ["dialog"], "dialog", "after")).toBeNull();
    expect(planMove(f, "Hud", ["dialog"], ROOT_ID, "before")).toBeNull();
    expect(planMove(f, "Hud", ["nope"], "floor", "before")).toBeNull();
    const roots = rootsOf(findOwner(f, "Hud")!);
    expect(planMove(f, "Hud", [roots[1]!.id], roots[0]!.id, "after")).toBeNull();
  });

  it("moves several nodes keeping their order, and ignores a node whose ancestor moves too", () => {
    const f = hudFile();
    const ops = planMove(f, "Hud", ["hp_label", "ghost", "message", "dialog"], "floor", "before")!;
    const g = applyOps(f, ops, ctx)!.file;
    const order = ids(g);
    const floor = order.indexOf("floor");
    // Moved in document order: ghost, dialog (with message inside), hp_label.
    expect(order.slice(floor - 4, floor)).toEqual(["ghost", "dialog", "message", "hp_label"]);
    expect(topmost(findOwner(f, "Hud")!, ["message", "dialog", "ghost"])).toEqual(["ghost", "dialog"]);
  });

  it("property: any move keeps the same set of nodes, creates no cycle, and undoes exactly", () => {
    const f = hudFile();
    const all = ids(f);
    fc.assert(
      fc.property(fc.subarray(all, { minLength: 1, maxLength: 4 }), fc.constantFrom(...all, ROOT_ID), fc.constantFrom<"before" | "after" | "into">("before", "after", "into"), (moving, target, pos) => {
        const ops = planMove(f, "Hud", moving, target, pos);
        if (ops === null) return;
        const r = applyOps(f, ops, ctx)!;
        expect(ids(r.file).slice().sort()).toEqual(all.slice().sort());
        expect(new Set(ids(r.file)).size).toBe(all.length);
        expect(applyOps(r.file, r.inverse, ctx)!.file).toEqual(f);
        expect(print(r.file)).toContain("artboard Hud");
      }),
      { numRuns: 300 },
    );
  });
});

describe("planKeyMove", () => {
  it("moves among siblings, indents under the previous sibling and outdents after the parent", () => {
    const f = hudFile();
    const roots = rootsOf(findOwner(f, "Hud")!).map((n) => n.id);
    const down = applyOps(f, planKeyMove(f, "Hud", roots[1]!, "down")!, ctx)!.file;
    expect(rootsOf(findOwner(down, "Hud")!).map((n) => n.id).slice(1, 3)).toEqual([roots[2], roots[1]]);
    expect(planKeyMove(f, "Hud", roots[0]!, "up")).toBeNull();
    expect(planKeyMove(f, "Hud", roots[roots.length - 1]!, "down")).toBeNull();
    const indent = applyOps(f, planKeyMove(f, "Hud", roots[1]!, "indent")!, ctx)!.file;
    expect(findNode(indent, { owner: "Hud", id: roots[0]! })!.children.map((c) => c.id)).toContain(roots[1]);
    expect(planKeyMove(f, "Hud", roots[0]!, "indent")).toBeNull();
    const out = applyOps(f, planKeyMove(f, "Hud", "message", "outdent")!, ctx)!.file;
    const r2 = rootsOf(findOwner(out, "Hud")!).map((n) => n.id);
    expect(r2[r2.indexOf("dialog") + 1]).toBe("message");
    expect(planKeyMove(f, "Hud", "ghost", "outdent")).toBeNull();
  });
});

describe("add, duplicate, delete, prefab", () => {
  it("adds nodes of each form with unique ids, as the last child of the parent", () => {
    let f = hudFile();
    for (const type of ["rect", "sprite", "nineslice", "text", "progress", "group"] as const) {
      const r = planAddNode(f, "Hud", type === "text" ? "dialog" : null, type)!;
      expect(r).not.toBeNull();
      f = applyOps(f, [r.op], ctx)!.file;
      expect(findNode(f, { owner: "Hud", id: r.id })!.nodeType).toBe(type);
    }
    expect(new Set(ids(f)).size).toBe(ids(f).length);
    expect(findNode(f, { owner: "Hud", id: "dialog" })!.children.map((c) => c.id)).toContain("text");
    expect(print(f).includes("rect rect at 0,0")).toBe(true);
    expect(cannotAdd({ ...f, decls: f.decls.filter((d) => d.kind !== "sprite") }, "sprite")).toBe("the file has no sprite yet");
    expect(cannotAdd(f, "rect")).toBeNull();
  });

  it("duplicates a subtree with fresh ids right after the original, many at once", () => {
    const f = hudFile();
    const { ops, newIds } = planDuplicate(f, "Hud", ["dialog", "ghost"])!;
    const g = applyOps(f, ops, ctx)!.file;
    expect(newIds).toEqual(["ghost_2", "dialog_2"]);
    const order = rootsOf(findOwner(g, "Hud")!).map((n) => n.id);
    expect(order[order.indexOf("ghost") + 1]).toBe("ghost_2");
    expect(order[order.indexOf("dialog") + 1]).toBe("dialog_2");
    expect(findNode(g, { owner: "Hud", id: "dialog_2" })!.children.map((c) => c.id)).toEqual(["message_2"]);
    expect(new Set(ids(g)).size).toBe(ids(g).length);
  });

  it("deletes the topmost selected nodes, children included", () => {
    const f = hudFile();
    const g = applyOps(f, planDelete(f, "Hud", ["dialog", "message", "ghost"])!, ctx)!.file;
    expect(ids(g)).not.toContain("message");
    expect(ids(g)).not.toContain("dialog");
    expect(ids(g)).not.toContain("ghost");
    expect(planDelete(f, "Hud", [])).toBeNull();
  });

  it("creates a prefab from a node: components and children move into a new declaration", () => {
    const f = hudFile();
    const r = planCreatePrefab(f, "Hud", "ghost")!;
    expect(r.name).toBe("Ghost");
    const g = applyOps(f, [r.op], ctx)!.file;
    const text = print(g);
    expect(text).toMatch(/prefab Ghost: ghost \{\n {2}PlayerController/);
    expect(findNode(g, { owner: "Hud", id: "ghost" })).not.toBeNull();
    const b = planCreatePrefab(g, "Hud", "dialog")!;
    expect(b.name).toBe("Dialog");
    expect(planCreatePrefab(f, "Hud", "nope")).toBeNull();
    const prefabs = applyOps(g, [b.op], ctx)!.file.decls.filter((d) => d.kind === "prefab").map((d) => (d.kind === "prefab" ? d.name : ""));
    expect(prefabs).toEqual(["Gem", "Bat", "Ghost", "Dialog"]);
    expect(allNodeIds(g).has("ghost")).toBe(true);
  });
});

describe("helpers", () => {
  it("validates node ids", () => {
    const f = hudFile();
    expect(validateNodeId(f, "boo")).toBeNull();
    expect(validateNodeId(f, "Boo")).toMatch(/snake_case/);
    expect(validateNodeId(f, "1up")).toMatch(/snake_case/);
    expect(validateNodeId(f, "ghost")).toMatch(/already used/);
    expect(validateNodeId(f, "ghost", "ghost")).toBeNull();
    expect(validateNodeId(f, "Player")).toMatch(/snake_case/);
  });
  it("drop position splits the row in quarters", () => {
    expect(dropPosition(2, 24, true)).toBe("before");
    expect(dropPosition(12, 24, true)).toBe("into");
    expect(dropPosition(22, 24, true)).toBe("after");
    expect(dropPosition(12, 24, false)).toBe("after");
    expect(dropPosition(10, 24, false)).toBe("before");
  });
});
