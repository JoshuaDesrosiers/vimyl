import fc from "fast-check";
import { print, type Expr, type FileNode, type PathExprNode } from "@griddle/lang";
import { describe, expect, it } from "vitest";
import { applyOp, applyOps, newComponent, newNode, type Op } from "./ops";
import { renameNodeId, renameViewModelProp, viewModelPropUsages, eachPath } from "./refs";
import { TEST_REGISTRY, hudFile } from "./test-ops";
import { cloneSubtree, componentAt, findNode, findOwner, findViewModel, rootsOf, takenNames, uniqueName, walk } from "./tree";

const ctx = { registry: TEST_REGISTRY };
const apply = (file: FileNode, op: Op): FileNode => {
  const r = applyOp(file, op, ctx);
  if (r === null) throw new Error(`op did not apply: ${JSON.stringify(op).slice(0, 200)}`);
  return r.file;
};
const ghost = { owner: "Hud", id: "ghost" };

describe("node operations", () => {
  it("insert, remove and move keep the tree consistent", () => {
    let f = hudFile();
    f = apply(f, { t: "insertNode", owner: "Hud", parent: "entities", index: 0, node: newNode("rect", "crate") });
    expect(findOwner(f, "Hud") && findNode(f, { owner: "Hud", id: "crate" })).not.toBeNull();
    f = apply(f, { t: "moveNode", node: { owner: "Hud", id: "crate" }, parent: null, index: 0 });
    expect(rootsOf(findOwner(f, "Hud")!)[0]!.id).toBe("crate");
    f = apply(f, { t: "removeNode", node: { owner: "Hud", id: "crate" } });
    expect(findNode(f, { owner: "Hud", id: "crate" })).toBeNull();
  });

  it("refuses to move a node into itself or its own descendant, and ignores a move that changes nothing", () => {
    const f = hudFile();
    expect(applyOp(f, { t: "moveNode", node: { owner: "Hud", id: "dialog" }, parent: "message", index: 0 })).toBeNull();
    expect(applyOp(f, { t: "moveNode", node: { owner: "Hud", id: "dialog" }, parent: "dialog", index: 0 })).toBeNull();
    const board = findOwner(f, "Hud")!;
    const idx = rootsOf(board).findIndex((n) => n.id === "floor");
    expect(applyOp(f, { t: "moveNode", node: { owner: "Hud", id: "floor" }, parent: null, index: idx })).toBeNull();
  });

  it("moving within one list uses the index after removal", () => {
    const f = hudFile();
    const before = rootsOf(findOwner(f, "Hud")!).map((n) => n.id);
    const g = apply(f, { t: "moveNode", node: { owner: "Hud", id: before[0]! }, parent: null, index: before.length - 1 });
    const after = rootsOf(findOwner(g, "Hud")!).map((n) => n.id);
    expect(after[after.length - 1]).toBe(before[0]);
    expect(after.slice(0, -1)).toEqual(before.slice(1));
  });

  it("setProp on an untouched node shares every other node (structural sharing)", () => {
    const f = hudFile();
    const g = apply(f, { t: "setProp", node: ghost, key: "at", value: { t: "vec", x: 1, y: 2 } });
    const a = rootsOf(findOwner(f, "Hud")!);
    const b = rootsOf(findOwner(g, "Hud")!);
    a.forEach((n, i) => (n.id === "ghost" ? expect(b[i]).not.toBe(n) : expect(b[i]).toBe(n)));
    expect(g.decls.filter((d, i) => d !== f.decls[i])).toHaveLength(1);
  });

  it("cloned subtrees get fresh ids", () => {
    const f = hudFile();
    const dialog = findNode(f, { owner: "Hud", id: "dialog" })!;
    const copy = cloneSubtree(dialog, takenNames(f));
    const ids: string[] = [];
    walk([copy], (n) => ids.push(n.id));
    expect(ids).toEqual(["dialog_2", "message_2"]);
    expect(uniqueName("ghost", new Set(["ghost", "ghost_2"]))).toBe("ghost_3");
    expect(uniqueName("ghost_2", new Set(["ghost_2"]))).toBe("ghost_3");
  });
});

describe("component operations", () => {
  it("add, move, disable, set and clear fields", () => {
    let f = hudFile();
    const at = { owner: "Hud", id: "ghost", index: 4 };
    f = apply(f, { t: "insertComponent", at, component: newComponent("Scanlines") });
    expect(componentAt(f, at)!.type).toBe("Scanlines");
    f = apply(f, { t: "setField", at, key: "strength", value: { t: "num", v: 0.4 } });
    expect(componentAt(f, at)!.fields).toHaveLength(1);
    f = apply(f, { t: "setDisabled", at, disabled: true });
    expect(componentAt(f, at)!.disabled).toBe(true);
    f = apply(f, { t: "moveComponent", at, to: 0 });
    expect(componentAt(f, { ...at, index: 0 })!.type).toBe("Scanlines");
    f = apply(f, { t: "setField", at: { ...at, index: 0 }, key: "strength", value: null });
    expect(componentAt(f, { ...at, index: 0 })!.fields).toEqual([]);
    expect(applyOp(f, { t: "setField", at: { ...at, index: 0 }, key: "strength", value: null })).toBeNull();
  });

  it("works on the root components of a prefab", () => {
    let f = hudFile();
    const at = { owner: "Gem", id: null, index: 0 };
    f = apply(f, { t: "setField", at, key: "gravityScale", value: { t: "num", v: 0.5 } });
    expect(componentAt(f, at)!.fields[0]!.key).toBe("gravityScale");
    expect(applyOp(f, { t: "insertComponent", at: { owner: "Hud", id: null, index: 0 }, component: newComponent("RigidBody") })).toBeNull();
  });

  it("removing a field and undoing puts it back at the same position", () => {
    const f = hudFile();
    const at = { owner: "Hud", id: "floor", index: 1 };
    const r = applyOp(f, { t: "setField", at, key: "friction", value: null }, ctx)!;
    const back = applyOp(r.file, r.inverse, ctx)!;
    expect(back.file).toEqual(f);
  });
});

describe("paint, view model and decl operations", () => {
  it("a paint stroke is one operation and undoing it restores every texel, also repeated pixels", () => {
    const f = hudFile();
    const op: Op = { t: "paintPixels", sprite: "gem", frame: 0, changes: [{ x: 0, y: 0, ch: "w" }, { x: 0, y: 0, ch: "k" }, { x: 2, y: 2, ch: "r" }, { x: 99, y: 0, ch: "r" }] };
    const r = applyOp(f, op)!;
    const sprite = r.file.decls.find((d) => d.kind === "sprite" && d.name === "gem");
    expect(sprite && sprite.kind === "sprite" && sprite.frames[0]!.rows[0]).toBe("k.y..");
    expect(sprite && sprite.kind === "sprite" && sprite.frames[0]!.rows[2]).toBe("yyryy");
    expect(applyOp(r.file, r.inverse)!.file).toEqual(f);
    expect(applyOp(f, { t: "paintPixels", sprite: "gem", frame: 0, changes: [{ x: 2, y: 0, ch: "y" }] })).toBeNull();
    expect(applyOp(f, { t: "paintPixels", sprite: "nope", frame: 0, changes: [{ x: 0, y: 0, ch: "k" }] })).toBeNull();
  });

  it("view model props: insert, replace, remove, and a duplicate name is refused", () => {
    let f = hudFile();
    const prop = { kind: "viewmodel-prop" as const, name: "lives", type: "number" as const, default: { t: "num" as const, v: 3 }, range: null, span: { line: 1, col: 1, len: 0 }, comments: [] };
    f = apply(f, { t: "insertVmProp", vm: "Player", index: 1, prop });
    expect(findViewModel(f, "Player")!.decl.props.map((p) => p.name)).toEqual(["name", "lives", "hp", "trail", "score", "isHurt"]);
    expect(applyOp(f, { t: "insertVmProp", vm: "Player", index: 0, prop })).toBeNull();
    f = apply(f, { t: "replaceVmProp", vm: "Player", index: 1, prop: { ...prop, default: { t: "num", v: 5 } } });
    f = apply(f, { t: "removeVmProp", vm: "Player", index: 1 });
    expect(findViewModel(f, "Player")!.decl.props).toHaveLength(5);
  });

  it("insertDecl, removeDecl and replaceDecl", () => {
    const f = hudFile();
    const board = f.decls.findIndex((d) => d.kind === "artboard");
    const decl = f.decls[board]!;
    if (decl.kind !== "artboard") throw new Error("no artboard");
    const g = apply(f, { t: "replaceDecl", index: board, decl: { ...decl, width: 128 } });
    expect((g.decls[board] as typeof decl).width).toBe(128);
    expect(applyOp(f, { t: "replaceDecl", index: board, decl: f.decls[0]! })).toBeNull();
    const h = apply(g, { t: "removeDecl", index: board });
    expect(h.decls).toHaveLength(f.decls.length - 1);
    expect(applyOp(h, { t: "insertDecl", index: 999, decl })).toBeNull();
  });
});

describe("reference-aware renames", () => {
  const paths = (f: FileNode): string[] => {
    const out: string[] = [];
    const add = (e: Expr | null): void => {
      if (e !== null) eachPath(e, (p: PathExprNode) => out.push(p.segments.join(".")));
    };
    for (const d of f.decls) {
      if (d.kind === "artboard") walk(d.nodes, (n) => add(n.bind));
      if (d.kind === "machine") for (const t of d.transitions) t.trigger.kind === "when" ? add(t.trigger.expr) : t.trigger.kind === "on" ? add(t.trigger.path) : undefined;
    }
    return out;
  };

  it("renaming a view model property rewrites bindings, machine conditions and triggers", () => {
    const f = hudFile();
    expect(viewModelPropUsages(f, "Player", "hp")).toBe(3);
    expect(viewModelPropUsages(f, "Player", "isHurt")).toBe(1);
    const g = renameViewModelProp(f, "Player", "hp", "health");
    expect(findViewModel(g, "Player")!.decl.props.map((p) => p.name)).toContain("health");
    expect(paths(g).filter((p) => p === "Player.hp")).toEqual([]);
    expect(paths(g).filter((p) => p === "Player.health")).toHaveLength(3);
    expect(print(g)).toContain("when Player.health < 25");
    const h = renameViewModelProp(f, "Player", "isHurt", "ouch");
    expect(print(h)).toContain("on Player.ouch");
  });

  it("refuses a rename onto an existing name or of a missing property", () => {
    const f = hudFile();
    expect(renameViewModelProp(f, "Player", "hp", "score")).toBe(f);
    expect(renameViewModelProp(f, "Player", "nope", "x")).toBe(f);
    expect(renameViewModelProp(f, "Nope", "hp", "x")).toBe(f);
  });

  it("renaming a node rewrites timeline tracks, and what it can not rewrite stays put", () => {
    const f = hudFile();
    const g = renameNodeId(f, "Hud", "ghost", "boo", TEST_REGISTRY);
    expect(findNode(g, { owner: "Hud", id: "boo" })).not.toBeNull();
    const tl = g.decls.find((d) => d.kind === "timeline" && d.name === "idle_float");
    expect(tl && tl.kind === "timeline" && tl.tracks.map((t) => t.node)).toEqual(["boo", "moon"]);
    expect(renameNodeId(f, "Hud", "ghost", "moon", TEST_REGISTRY)).toBe(f);
    expect(renameNodeId(f, "Hud", "nope", "x", TEST_REGISTRY)).toBe(f);
  });

  it("renaming then undoing restores the file exactly", () => {
    const f = hudFile();
    const r = applyOp(f, { t: "renameVmProp", vm: "Player", from: "hp", to: "health" }, ctx)!;
    expect(applyOp(r.file, r.inverse, ctx)!.file).toBe(f);
  });

  it("property: applyOps then its inverse is the identity for batches of position edits", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: -50, max: 150 }), fc.integer({ min: -50, max: 150 })), { minLength: 1, maxLength: 10 }), (moves) => {
        const f = hudFile();
        const ops: Op[] = moves.map(([x, y]) => ({ t: "setProp", node: ghost, key: "at", value: { t: "vec", x, y } }));
        const r = applyOps(f, ops, ctx);
        if (r === null) return;
        expect(applyOps(r.file, r.inverse, ctx)!.file).toEqual(f);
      }),
    );
  });
});
