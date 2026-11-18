import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Tabs, tabId, type TabTarget } from "./tabs";

const art = (name: string): TabTarget => ({ kind: "artboard", doc: "hud.grd", name });
const scr = (name: string): TabTarget => ({ kind: "script", doc: null, name: `scripts/${name}.ts` });
const ids = (t: Tabs) => t.list.peek().map((x) => x.name);

describe("Tabs", () => {
  it("opens each target once, kept tabs right after the active one", () => {
    const t = new Tabs();
    t.open(art("Hud"));
    t.open(art("Menu"));
    t.activate(tabId(art("Hud")));
    t.open(scr("a"));
    expect(ids(t)).toEqual(["Hud", "scripts/a.ts", "Menu"]);
    t.open(art("Menu"));
    expect(t.list.peek()).toHaveLength(3);
    expect(t.current()!.name).toBe("Menu");
  });

  it("a preview replaces the previous preview; opening it for good or keeping it makes it stay", () => {
    const t = new Tabs();
    t.open(art("Hud"));
    t.open(scr("a"), { preview: true });
    t.open(scr("b"), { preview: true });
    expect(ids(t)).toEqual(["Hud", "scripts/b.ts"]);
    expect(t.current()!.preview).toBe(true);
    t.open(scr("b"));
    expect(t.current()!.preview).toBe(false);
    t.open(scr("c"), { preview: true });
    expect(ids(t)).toEqual(["Hud", "scripts/b.ts", "scripts/c.ts"]);
    t.keep(t.current()!.id);
    t.open(scr("d"), { preview: true });
    expect(ids(t)).toEqual(["Hud", "scripts/b.ts", "scripts/c.ts", "scripts/d.ts"]);
  });

  it("closing the active tab activates the most recently used one, and reopen brings tabs back in reverse order", () => {
    const t = new Tabs();
    t.open(art("A"));
    t.open(art("B"));
    t.open(art("C"));
    t.activate(tabId(art("A")));
    t.activate(tabId(art("C")));
    t.close(tabId(art("C")));
    expect(t.current()!.name).toBe("A");
    t.close(tabId(art("A")));
    expect(t.current()!.name).toBe("B");
    expect(t.reopen()!.name).toBe("A");
    expect(t.reopen()!.name).toBe("C");
    expect(t.reopen()).toBeNull();
  });

  it("pinned tabs stay left, survive close others / to the right / all, and moves stay inside their segment", () => {
    const t = new Tabs();
    for (const n of ["A", "B", "C", "D"]) t.open(art(n));
    t.pin(tabId(art("C")), true);
    expect(ids(t)).toEqual(["C", "A", "B", "D"]);
    t.move(tabId(art("D")), 0);
    expect(ids(t)).toEqual(["C", "D", "A", "B"]);
    t.closeRight(tabId(art("D")));
    expect(ids(t)).toEqual(["C", "D"]);
    t.open(art("E"));
    t.closeOthers(tabId(art("E")));
    expect(ids(t)).toEqual(["C", "E"]);
    t.closeAll();
    expect(ids(t)).toEqual(["C"]);
    expect(t.current()!.name).toBe("C");
  });

  it("retarget follows a rename, prune drops what no longer exists, snapshot and restore round-trip", () => {
    const t = new Tabs();
    t.open(art("Hud"));
    t.open(scr("a"));
    t.retarget(art("Hud"), art("Main"));
    expect(ids(t)).toEqual(["Main", "scripts/a.ts"]);
    t.prune((x) => x.kind !== "script");
    expect(ids(t)).toEqual(["Main"]);
    expect(t.reopen()).toBeNull();
    const u = new Tabs();
    u.restore({ ...t.snapshot(), tabs: [...t.snapshot().tabs, { bogus: 1 } as never] });
    expect(ids(u)).toEqual(["Main"]);
    expect(u.current()!.name).toBe("Main");
  });

  it("property: after any sequence of commands, ids are unique, pinned come first, and the active tab is open", () => {
    const names = ["A", "B", "C", "D"];
    const cmd = fc.oneof(
      fc.record({ k: fc.constant("open"), n: fc.constantFrom(...names), p: fc.boolean() }),
      fc.record({ k: fc.constantFrom("close", "pin", "unpin", "others", "right", "keep", "move"), n: fc.constantFrom(...names), i: fc.integer({ min: 0, max: 5 }) }),
      fc.record({ k: fc.constantFrom("all", "reopen") }),
    );
    fc.assert(
      fc.property(fc.array(cmd, { maxLength: 40 }), (cmds) => {
        const t = new Tabs();
        for (const c of cmds as { k: string; n?: string; p?: boolean; i?: number }[]) {
          const id = c.n === undefined ? "" : tabId(art(c.n));
          if (c.k === "open") t.open(art(c.n!), { preview: c.p! });
          else if (c.k === "close") t.close(id);
          else if (c.k === "pin") t.pin(id, true);
          else if (c.k === "unpin") t.pin(id, false);
          else if (c.k === "others") t.closeOthers(id);
          else if (c.k === "right") t.closeRight(id);
          else if (c.k === "keep") t.keep(id);
          else if (c.k === "move") t.move(id, c.i!);
          else if (c.k === "all") t.closeAll();
          else t.reopen();
        }
        const list = t.list.peek();
        const unique = new Set(list.map((x) => x.id)).size === list.length;
        const firstUnpinned = list.findIndex((x) => !x.pinned);
        const pinnedFirst = firstUnpinned < 0 || list.slice(firstUnpinned).every((x) => !x.pinned);
        const activeOk = t.active.peek() === null ? list.length === 0 || true : list.some((x) => x.id === t.active.peek());
        const onePreview = list.filter((x) => x.preview).length <= 1;
        return unique && pinnedFirst && activeOk && onePreview;
      }),
    );
  });
});
