// @vitest-environment happy-dom
import axe from "axe-core";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, key, render, type } from "../test-utils";
import { Button } from "./Button";
import { Menu, filterMenu, type MenuEntry } from "./Menu";
import { Seg } from "./Seg";
import { Splitter } from "./Splitter";
import { Tabs } from "./Tabs";
import { Tree, type TreeItem } from "./Tree";

function items(n: number): TreeItem[] {
  const out: TreeItem[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ id: `n${i}`, label: `node ${i}`, depth: i % 3 === 0 ? 0 : 1, expandable: i % 3 === 0, expanded: true, selected: false, posInSet: i + 1, setSize: n, content: <span>node {i}</span> });
  }
  return out;
}

function Harness({ rows }: { rows: TreeItem[] }) {
  const [focus, setFocus] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <div>
      <Tree
        label="Scene hierarchy"
        items={rows.map((r) => ({ ...r, selected: r.id === sel }))}
        focusedId={focus}
        onFocusChange={setFocus}
        onSelect={(id) => setSel(id)}
        onToggle={() => undefined}
      />
      <output data-testid="sel">{sel}</output>
    </div>
  );
}

describe("Tree", () => {
  it("has the tree roles, a single tab stop and arrow-key navigation", () => {
    const r = render(<Harness rows={items(6)} />);
    const tree = r.container.querySelector('[role="tree"]')!;
    const rows = [...tree.querySelectorAll('[role="treeitem"]')] as HTMLElement[];
    expect(rows).toHaveLength(6);
    expect(rows.filter((x) => x.tabIndex === 0)).toHaveLength(1);
    expect(rows[0]!.getAttribute("aria-level")).toBe("1");
    expect(rows[1]!.getAttribute("aria-level")).toBe("2");
    expect(rows[2]!.getAttribute("aria-setsize")).toBe("6");
    rows[0]!.focus();
    key(rows[0]!, "ArrowDown");
    const after = [...tree.querySelectorAll('[role="treeitem"]')] as HTMLElement[];
    expect(after[1]!.tabIndex).toBe(0);
    expect(after[0]!.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(after[1]);
    expect(r.container.querySelector('[data-testid="sel"]')!.textContent).toBe("n1");
    key(after[1]!, "End");
    expect((document.activeElement as HTMLElement).dataset.treeId).toBe("n5");
    r.unmount();
  });

  it("type-to-select moves to the row whose label starts with the letters", () => {
    const rows = items(4).map((x, i) => ({ ...x, label: ["alpha", "beta", "gamma", "beta two"][i]! }));
    const r = render(<Harness rows={rows} />);
    const first = r.container.querySelector('[role="treeitem"]') as HTMLElement;
    first.focus();
    key(first, "g");
    expect((document.activeElement as HTMLElement).dataset.treeId).toBe("n2");
    r.unmount();
  });

  it("virtualizes long lists but keeps the ARIA positions", () => {
    const r = render(<Harness rows={items(1000)} />);
    const rendered = r.container.querySelectorAll('[role="treeitem"]');
    expect(rendered.length).toBeGreaterThan(0);
    expect(rendered.length).toBeLessThan(80);
    expect(rendered[0]!.getAttribute("aria-setsize")).toBe("1000");
    r.unmount();
  });

  it("clicking selects", () => {
    const r = render(<Harness rows={items(3)} />);
    click(r.container.querySelectorAll('[role="treeitem"]')[2]!);
    expect(r.container.querySelector('[data-testid="sel"]')!.textContent).toBe("n2");
    r.unmount();
  });
});

describe("Menu", () => {
  const entries: MenuEntry[] = [
    { kind: "group", label: "Physics", items: [{ id: "RigidBody", label: "RigidBody" }, { id: "BoxCollider", label: "BoxCollider" }] },
    { kind: "group", label: "Effects", items: [{ id: "HitFlash", label: "HitFlash" }] },
  ];

  it("filters by label and by group name", () => {
    expect(filterMenu(entries, "box")).toEqual([{ kind: "group", label: "Physics", items: [{ id: "BoxCollider", label: "BoxCollider" }] }]);
    expect(filterMenu(entries, "effects")).toHaveLength(1);
    expect(filterMenu(entries, "zzz")).toEqual([]);
    expect(filterMenu(entries, "")).toHaveLength(2);
  });

  it("opens with the search focused, arrows move through items, Enter picks, Escape closes", () => {
    const pick = vi.fn();
    const close = vi.fn();
    const r = render(<Menu label="Add component" entries={entries} onPick={pick} onClose={close} searchable />);
    expect(document.activeElement?.getAttribute("type")).toBe("search");
    key(document.activeElement!, "ArrowDown");
    const items = [...r.container.querySelectorAll('[role="menuitem"]')] as HTMLElement[];
    expect(document.activeElement).toBe(items[0]);
    key(items[0]!, "ArrowDown");
    expect(document.activeElement).toBe(items[1]);
    click(items[1]!);
    expect(pick).toHaveBeenCalledWith("BoxCollider");
    key(items[1]!, "Escape");
    expect(close).toHaveBeenCalled();
    type(r.container.querySelector("input")!, "hit");
    expect(r.container.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
    r.unmount();
  });
});

describe("Tabs, Seg, Splitter, Button", () => {
  it("tabs use roving tabindex and select with arrows", () => {
    const on = vi.fn();
    const tabs = [{ id: "a", label: "a.grd" }, { id: "b", label: "b.grd" }];
    const r = render(<Tabs label="Open files" tabs={tabs} selected="a" onSelect={on} />);
    const els = [...r.container.querySelectorAll('[role="tab"]')] as HTMLElement[];
    expect(els.map((e) => e.tabIndex)).toEqual([0, -1]);
    expect(els[0]!.getAttribute("aria-selected")).toBe("true");
    key(els[0]!, "ArrowRight");
    expect(on).toHaveBeenCalledWith("b");
    r.unmount();
  });

  it("seg marks exactly one option pressed", () => {
    const on = vi.fn();
    const r = render(<Seg label="Mode" options={[{ value: "design", label: "Design" }, { value: "code", label: "Code" }]} value="code" onChange={on} />);
    const b = [...r.container.querySelectorAll("button")];
    expect(b.map((x) => x.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    click(b[0]!);
    expect(on).toHaveBeenCalledWith("design");
    r.unmount();
  });

  it("a splitter is a focusable separator operated with arrows", () => {
    const change = vi.fn();
    const commit = vi.fn();
    const r = render(<Splitter label="Resize left panel" value={264} min={180} max={480} onChange={change} onCommit={commit} />);
    const s = r.container.querySelector('[role="separator"]') as HTMLElement;
    expect(s.getAttribute("aria-valuenow")).toBe("264");
    expect(s.tabIndex).toBe(0);
    const e = key(s, "ArrowRight");
    expect(e.defaultPrevented).toBe(true);
    expect(change).toHaveBeenCalledWith(272);
    expect(commit).toHaveBeenCalledWith(272);
    key(s, "Home");
    expect(change).toHaveBeenLastCalledWith(180);
    r.unmount();
  });

  it("buttons are type=button", () => {
    const r = render(<Button>Save</Button>);
    expect(r.container.querySelector("button")!.type).toBe("button");
    r.unmount();
  });
});

describe("axe", () => {
  it("the primitives together have no violations", async () => {
    const r = render(
      <main>
        <Seg label="Mode" options={[{ value: "design", label: "Design" }, { value: "code", label: "Code" }]} value="design" onChange={() => undefined} />
        <Tabs label="Open files" tabs={[{ id: "a", label: "a.grd" }, { id: "b", label: "b.grd" }]} selected="a" onSelect={() => undefined} />
        <Splitter label="Resize left panel" value={264} min={180} max={480} onChange={() => undefined} />
        <Harness rows={items(5)} />
        <Menu label="Add component" entries={[{ kind: "group", label: "Physics", items: [{ id: "x", label: "RigidBody" }] }]} onPick={() => undefined} onClose={() => undefined} searchable />
      </main>,
    );
    const result = await axe.run(r.container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
    r.unmount();
  });
});
