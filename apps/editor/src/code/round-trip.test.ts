import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parse, print, stripSpans, type FileNode } from "@griddle/lang";
import { applyOp } from "../model/ops";
import { Project } from "../model/project";
import { HUD_TEXT, TEST_REGISTRY, hudFile, randomOp } from "../model/test-ops";
import { countComponentRefs, renameComponent } from "./rename";
import { PARSE_DELAY_MS, SourceSync, minimalEdit, normalizeBreaks, parseSource, sameFile, type Timers } from "./round-trip";

function hudProject(): Project {
  return Project.fromFiles("t", new Map([["hud.grd", HUD_TEXT]]));
}

/** Timers a test steps by hand. */
function fakeTimers(): Timers & { run(): void; waiting(): number; delays: number[] } {
  const timers = new Map<number, () => void>();
  const delays: number[] = [];
  let n = 0;
  return {
    delays,
    set(fn, ms) {
      delays.push(ms);
      timers.set(++n, fn);
      return n;
    },
    clear(h) {
      timers.delete(h as number);
    },
    run() {
      const all = [...timers.values()];
      timers.clear();
      for (const f of all) f();
    },
    waiting: () => timers.size,
  };
}

const apply = (file: FileNode, ops: ReturnType<typeof randomOp>[]): FileNode => {
  let f = file;
  for (const op of ops) f = applyOp(f, op, { registry: TEST_REGISTRY })?.file ?? f;
  return f;
};

describe("minimalEdit", () => {
  it("is the middle that differs, after the common start and end", () => {
    expect(minimalEdit("hello world", "hello brave world")).toEqual({ from: 6, to: 6, insert: "brave " });
    expect(minimalEdit("abc", "abc")).toBeNull();
    expect(minimalEdit("abc", "")).toEqual({ from: 0, to: 3, insert: "" });
    expect(minimalEdit("aXb", "aYYb")).toEqual({ from: 1, to: 2, insert: "YY" });
  });

  it("applying it to `from` always gives `to` (property)", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.string({ maxLength: 40 }), (a, b) => {
        const e = minimalEdit(a, b);
        const got = e === null ? a : a.slice(0, e.from) + e.insert + a.slice(e.to);
        expect(got).toBe(b);
      }),
    );
  });

  it("leaves the text before and after the change alone, so a cursor there does not move", () => {
    const a = "line one\nline two\nline three\n";
    const b = "line one\nline 2\nline three\n";
    const e = minimalEdit(a, b)!;
    expect(e.from).toBeGreaterThan(a.indexOf("two") - 2);
    expect(e.to).toBeLessThanOrEqual(a.indexOf("three"));
  });
});

describe("SourceSync: text to visual (R1.3)", () => {
  it("parses 150 ms after the last keystroke and replaces the document's AST as one undoable command", () => {
    const p = hudProject();
    const timers = fakeTimers();
    const sync = new SourceSync(p, "hud.grd", timers);
    const doc = p.doc("hud.grd")!;
    const edited = HUD_TEXT.replace("sprite moon at 6,6", "sprite moon at 9,9");
    sync.edit(edited);
    sync.edit(edited);
    expect(timers.waiting()).toBe(1);
    expect(timers.delays).toEqual([PARSE_DELAY_MS, PARSE_DELAY_MS]);
    expect(sync.pending.value).toBe(true);
    expect(doc.dirty.peek()).toBe(false);
    timers.run();
    expect(sync.pending.value).toBe(false);
    expect(sync.problems.value).toEqual([]);
    expect(doc.dirty.peek()).toBe(true);
    expect(doc.text()).toContain("sprite moon at 9,9");
    expect(doc.history.undo()).toBe("Edit source");
    expect(doc.text()).toContain("sprite moon at 6,6");
    expect(doc.dirty.peek()).toBe(false);
  });

  it("keeps the last valid scene when the text does not parse, and shows the errors", () => {
    const p = hudProject();
    const timers = fakeTimers();
    const sync = new SourceSync(p, "hud.grd", timers);
    const doc = p.doc("hud.grd")!;
    const before = doc.file.peek();
    sync.edit(HUD_TEXT.replace("artboard Hud 96x64 bg=k", "artboard Hud 96x bg=k"));
    timers.run();
    expect(doc.file.peek()).toBe(before);
    expect(doc.dirty.peek()).toBe(false);
    expect(sync.problems.value.length).toBeGreaterThan(0);
    expect(sync.problems.value[0]!.severity).toBe("error");
    // Fixing it applies the edit and clears the problems.
    sync.edit(HUD_TEXT.replace("sprite moon at 6,6", "sprite moon at 7,7"));
    timers.run();
    expect(sync.problems.value).toEqual([]);
    expect(doc.text()).toContain("at 7,7");
  });

  it("text that means the same AST is not a change (no empty undo step, the file is still clean)", () => {
    const p = hudProject();
    const timers = fakeTimers();
    const sync = new SourceSync(p, "hud.grd", timers);
    sync.edit(`${HUD_TEXT}\n\n\n`);
    timers.run();
    expect(p.doc("hud.grd")!.dirty.peek()).toBe(false);
    sync.edit(HUD_TEXT.replace(/  /g, "    "));
    timers.run();
    expect(p.doc("hud.grd")!.dirty.peek()).toBe(false);
  });

  it("a burst of edits is one undo step", () => {
    const p = hudProject();
    const timers = fakeTimers();
    const sync = new SourceSync(p, "hud.grd", timers, 0);
    const doc = p.doc("hud.grd")!;
    for (const x of [7, 8, 9]) {
      sync.edit(HUD_TEXT.replace("sprite moon at 6,6", `sprite moon at ${x},${x}`));
      timers.run();
    }
    expect(doc.text()).toContain("at 9,9");
    expect(doc.history.undo()).toBe("Edit source");
    expect(doc.text()).toContain("sprite moon at 6,6");
  });

  it("flush parses at once (a save, a switch of tab)", () => {
    const p = hudProject();
    const timers = fakeTimers();
    const sync = new SourceSync(p, "hud.grd", timers);
    sync.edit(HUD_TEXT.replace("sprite moon at 6,6", "sprite moon at 5,5"));
    sync.flush();
    expect(timers.waiting()).toBe(0);
    expect(p.doc("hud.grd")!.text()).toContain("at 5,5");
    sync.flush();
  });

  it("a file that did not parse when it was opened is read-only until its text parses, then it is a normal document", () => {
    const broken = "griddle 1\nartboard A 8x {\n}\n";
    const p = Project.fromFiles("t", new Map([["a.grd", broken]]));
    expect(p.doc("a.grd")!.readOnly).toBe(true);
    const timers = fakeTimers();
    const sync = new SourceSync(p, "a.grd", timers);
    sync.edit("griddle 1\nartboard A 8x8 {\n  rect r at 0,0 size 2x2 fill=k\n}\n");
    timers.run();
    const doc = p.doc("a.grd")!;
    expect(doc.readOnly).toBe(false);
    expect(doc.run("Move", [{ t: "setProp", node: { owner: "A", id: "r" }, key: "at", value: { t: "vec", x: 1, y: 1 } }])).toBe(true);
  });

  it("an unchanged parse of a still-broken file keeps it read-only and reports the problem", () => {
    const p = Project.fromFiles("t", new Map([["a.grd", "griddle 1\nartboard A 8x {\n}\n"]]));
    const timers = fakeTimers();
    const sync = new SourceSync(p, "a.grd", timers);
    sync.edit("griddle 1\nartboard A 8x\n");
    timers.run();
    expect(p.doc("a.grd")!.readOnly).toBe(true);
    expect(sync.problems.value.length).toBeGreaterThan(0);
  });
});

describe("SourceSync: visual to text", () => {
  it("tells the editor the canonical text when something else changes the document, not when its own edit did", () => {
    const p = hudProject();
    const timers = fakeTimers();
    const sync = new SourceSync(p, "hud.grd", timers);
    const seen: string[] = [];
    const off = sync.onVisualChange((t) => void seen.push(t));
    const doc = p.doc("hud.grd")!;
    doc.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "moon" }, key: "at", value: { t: "vec", x: 20, y: 20 } }]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("sprite moon at 20,20");
    expect(seen[0]).not.toContain("\r");
    sync.edit(seen[0]!.replace("at 20,20", "at 21,21"));
    timers.run();
    expect(seen).toHaveLength(1);
    doc.history.undo();
    expect(seen).toHaveLength(2);
    off();
    doc.history.undo();
    expect(seen).toHaveLength(2);
  });
});

describe("the text of a file and its AST agree (properties)", () => {
  it("for random visual edits, the printed text parses to the same AST, and the text edit that follows is the same file", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(1000), { minLength: 0, maxLength: 12 }), (picks) => {
        let n = 0;
        const pick = (m: number): number => (m <= 0 ? 0 : picks[n++ % Math.max(1, picks.length)]! % m);
        let file = hudFile();
        for (let i = 0; i < picks.length; i++) file = apply(file, [randomOp(file, pick)]);
        const text = print(file, TEST_REGISTRY);
        const back = parseSource(text);
        expect(back.ok).toBe(true);
        if (!back.ok) return;
        expect(JSON.stringify(stripSpans(back.file))).toBe(JSON.stringify(stripSpans(parse(print(back.file, TEST_REGISTRY)).file)));
        expect(sameFile(back.file, file) || print(back.file, TEST_REGISTRY) === text).toBe(true);
        // Text edits applied to the document land on the same AST.
        const p = hudProject();
        const sync = new SourceSync(p, "hud.grd", fakeTimers(), 0);
        sync.edit(text);
        sync.flush();
        expect(print(p.doc("hud.grd")!.file.peek(), TEST_REGISTRY)).toBe(text);
      }),
      { numRuns: 40 },
    );
  });

  it("printing is stable through the editor: text, parse, print, parse gives the same text (idempotence)", () => {
    const once = print(hudFile(), TEST_REGISTRY);
    const twice = print(parse(once).file, TEST_REGISTRY);
    expect(twice).toBe(once);
    expect(normalizeBreaks("a\r\nb\rc")).toBe("a\nb\nc");
  });
});

describe("renaming a component (R2.4)", () => {
  it("counts the references on nodes and prefabs, and renames them all, keeping fields", () => {
    const file = hudFile();
    expect(countComponentRefs(file, "Pickup")).toBe(1);
    expect(countComponentRefs(file, "PlayerController")).toBe(1);
    expect(countComponentRefs(file, "Nothing")).toBe(0);
    const renamed = renameComponent(file, "Pickup", "Collectable");
    expect(countComponentRefs(renamed, "Pickup")).toBe(0);
    expect(countComponentRefs(renamed, "Collectable")).toBe(1);
    expect(print(renamed)).toContain("Collectable { }");
    expect(renameComponent(file, "Nothing", "X")).toBe(file);
    expect(renameComponent(file, "Pickup", "Pickup")).toBe(file);
  });

  it("renaming and renaming back is the identity (property)", () => {
    fc.assert(
      fc.property(fc.constantFrom("PlayerController", "Pickup", "Damager", "Spawner", "RigidBody", "HitFlash"), fc.stringMatching(/^[A-Z][a-z]{2,6}$/), (from, to) => {
        const file = hudFile();
        const there = renameComponent(file, from, `Z${to}`);
        expect(countComponentRefs(there, from)).toBe(0);
        expect(JSON.stringify(stripSpans(renameComponent(there, `Z${to}`, from)))).toBe(JSON.stringify(stripSpans(file)));
      }),
    );
  });
});
