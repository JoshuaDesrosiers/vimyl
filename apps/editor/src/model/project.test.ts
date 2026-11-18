import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ProjectFiles } from "../io/files";
import { Doc } from "./doc";
import { Project, loadScanner } from "./project";
import { HUD_TEXT, TEST_REGISTRY } from "./test-ops";
import { Selection, selKey, type SelItem } from "./selection";

const script = (name: string): string => readFileSync(fileURLToPath(new URL(`../../../../examples/scripts/${name}.ts`, import.meta.url)), "utf8");

function hudProject(): Project {
  const files: ProjectFiles = new Map<string, string | Uint8Array>([
    ["hud.grd", HUD_TEXT],
    ["scripts/PlayerController.ts", script("PlayerController")],
    ["scripts/Spawner.ts", script("Spawner")],
    ["scripts/Pickup.ts", script("Pickup")],
    ["scripts/Damager.ts", script("Damager")],
    ["scripts/DamageTrail.ts", script("DamageTrail")],
    ["art/ghost.png", new Uint8Array([137, 80, 78, 71])],
    ["README.md", "# hud"],
  ]);
  return Project.fromFiles("hud", files);
}

const move = { t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 12, y: 42 } } as const;

describe("Doc", () => {
  it("keeps the original text byte for byte until something changes, then prints canonical text", () => {
    const text = HUD_TEXT.replace("sprite moon at 6,6", "sprite   moon   at 6,6");
    const doc = Doc.open("hud.grd", text, () => TEST_REGISTRY);
    expect(doc.readOnly).toBe(false);
    expect(doc.text()).toBe(text);
    expect(doc.run("Move", [move])).toBe(true);
    expect(doc.dirty.value).toBe(true);
    const printed = doc.text();
    expect(printed).not.toBe(text);
    expect(printed).toContain("sprite ghost at 12,42");
    expect(printed).toContain("sprite moon at 6,6");
    doc.markSaved();
    expect(doc.dirty.value).toBe(false);
    expect(doc.text()).toBe(printed);
    doc.undo();
    expect(doc.dirty.value).toBe(true);
  });

  it("a file with a syntax error opens read-only and is never rewritten", () => {
    const bad = "griddle 1\nartboard Hud 96x64 {\n  rect a at 0,0 size 4x4 fill=\n}\n";
    const doc = Doc.open("bad.grd", bad, () => TEST_REGISTRY);
    expect(doc.readOnly).toBe(true);
    expect(doc.syntax.length).toBeGreaterThan(0);
    expect(doc.run("x", [move])).toBe(false);
    expect(doc.undo()).toBeNull();
    expect(doc.text()).toBe(bad);
    expect(doc.problems.value.length).toBeGreaterThan(0);
  });

  it("recomputes problems after an edit and reports every change", () => {
    const doc = Doc.open("hud.grd", HUD_TEXT, () => TEST_REGISTRY);
    expect(doc.problems.value.filter((d) => d.severity === "error")).toEqual([]);
    const seen: string[] = [];
    doc.onChange((c) => seen.push(c.source));
    doc.run("Break", [{ t: "setField", at: { owner: "Hud", id: "floor", index: 1 }, key: "width", value: { t: "str", v: "wide" } }]);
    expect(doc.problems.value.some((d) => d.code === "grd/field-type")).toBe(true);
    doc.undo();
    expect(doc.problems.value.filter((d) => d.severity === "error")).toEqual([]);
    expect(seen).toEqual(["do", "undo"]);
    expect(doc.revision.value).toBe(2);
  });
});

describe("Project", () => {
  it("sorts the files into documents, scripts, assets and the rest, and snapshots them back", () => {
    const p = hudProject();
    expect(p.docs.value.map((d) => d.path)).toEqual(["hud.grd"]);
    expect([...p.scripts.value.keys()]).toHaveLength(5);
    expect([...p.assets.value.keys()]).toEqual(["art/ghost.png"]);
    expect(p.activeDoc.value!.path).toBe("hud.grd");
    expect(p.activeOwner.value).toBe("Hud");
    const snap = p.snapshot();
    expect([...snap.keys()].sort()).toEqual(["README.md", "art/ghost.png", "hud.grd", "scripts/DamageTrail.ts", "scripts/Damager.ts", "scripts/Pickup.ts", "scripts/PlayerController.ts", "scripts/Spawner.ts"]);
    expect(snap.get("hud.grd")).toBe(HUD_TEXT);
    expect(snap.get("scripts/Pickup.ts")).toBe(script("Pickup"));
    expect(p.changedFiles().size).toBe(0);
    expect(p.dirty.value).toBe(false);
  });

  it("builds the registry from the scripts, so the example file validates without errors", async () => {
    // The static scan is a lazy chunk: the registry has the script components once it is loaded.
    await loadScanner();
    const p = hudProject();
    expect(p.registry.value.get("PlayerController")!.fields.map((f) => f.key)).toEqual(["speed", "jumpVelocity", "coyoteMs", "player"]);
    expect(p.activeDoc.value!.problems.value.filter((d) => d.severity === "error")).toEqual([]);
    expect(p.activeDoc.value!.problems.value.filter((d) => d.code === "grd/unknown-component")).toEqual([]);
  });

  it("tracks dirty state and which files changed; saving cleans them", () => {
    const p = hudProject();
    p.activeDoc.value!.run("Move", [move]);
    p.setScript("scripts/Pickup.ts", script("Pickup") + "\n// edited\n");
    p.setAsset("art/new.png", new Uint8Array([1, 2, 3]));
    expect(p.dirty.value).toBe(true);
    const changed = p.changedFiles();
    expect([...changed.keys()].sort()).toEqual(["art/new.png", "hud.grd", "scripts/Pickup.ts"]);
    p.markSaved(changed);
    expect(p.dirty.value).toBe(false);
    expect(p.changedFiles().size).toBe(0);
  });

  it("an extracted schema replaces the static scan for its script", () => {
    const p = hudProject();
    p.extractedSchemas.value = new Map([["scripts/Pickup.ts", [{ type: "Pickup", category: "Scripts", fields: [], source: { script: "./scripts/Pickup.ts" } }]]]);
    expect(p.registry.value.get("Pickup")!.fields).toEqual([]);
  });

  it("switching the active document clears the selection", () => {
    const p = hudProject();
    p.addDoc("menu.grd", "griddle 1\n");
    expect(p.activePath.value).toBe("menu.grd");
    p.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]);
    p.activate("hud.grd");
    expect(p.selection.items.value).toEqual([]);
    expect(p.doc("menu.grd")).not.toBeNull();
  });

  it("the scope follows the chosen prefab and falls back to the first artboard when it vanishes", () => {
    const p = hudProject();
    p.scope.value = "Gem";
    expect(p.activeOwner.value).toBe("Gem");
    p.scope.value = "Missing";
    expect(p.activeOwner.value).toBe("Hud");
  });
});

describe("Selection", () => {
  const a: SelItem = { kind: "node", owner: "Hud", id: "a" };
  const b: SelItem = { kind: "node", owner: "Hud", id: "b" };
  const c: SelItem = { kind: "node", owner: "Hud", id: "c" };
  const g: SelItem = { kind: "prefab", name: "Gem" };

  it("sets, toggles, extends over a range and prunes", () => {
    const s = new Selection();
    s.set([a]);
    s.toggle(c);
    expect(s.items.value).toEqual([a, c]);
    expect(s.primary.value).toEqual(c);
    s.toggle(a);
    expect(s.items.value).toEqual([c]);
    s.set([a]);
    s.extendTo([a, b, c], c);
    expect(s.items.value).toEqual([a, b, c]);
    s.extendTo([a, b, c], b);
    expect(s.items.value).toEqual([a, b]);
    s.prune((i) => selKey(i) !== selKey(b));
    expect(s.items.value).toEqual([a]);
    s.clear();
    expect(s.primary.value).toBeNull();
  });

  it("keys distinguish nodes of different owners and prefabs", () => {
    expect(selKey(a)).not.toBe(selKey({ kind: "node", owner: "Menu", id: "a" }));
    expect(selKey(g)).toBe("p:Gem");
    const s = new Selection();
    s.set([a, a, g]);
    expect(s.items.value).toEqual([a, g]);
    expect(s.has(g)).toBe(true);
  });
});
