import { describe, expect, it } from "vitest";
import { fernwayDoc, find, newState, sampleDoc } from "../doc/model";
import type { EditorState } from "../doc/model";
import { matchSel } from "../doc/select";
import { runPipeline } from "./commands";
import { normalKey } from "./keys";

/** Presses each character as a key. */
const press = (s: EditorState, keys: string): EditorState => [...keys].reduce((st, k) => normalKey(st, { key: k }).state, s);

/** A state with the first child of the Home screen's 4-card grid selected. */
const onCard = (): { s: EditorState; grid: string } => {
  const s0 = newState(fernwayDoc());
  const grid = matchSel(s0.doc, "g2")[0] as string;
  return { s: { ...s0, sel: find(s0.doc, grid)?.node.k[0]?.id ?? null }, grid };
};

describe("normal-mode keys", () => {
  it("3dd deletes three siblings and u brings them back", () => {
    const { s, grid } = onCard();
    expect(find(s.doc, grid)?.node.k).toHaveLength(4);
    const r = press(s, "3dd");
    expect(find(r.doc, grid)?.node.k).toHaveLength(1);
    expect(r.yank).toHaveLength(3);
    expect(find(press(r, "u").doc, grid)?.node.k).toHaveLength(4);
  });

  it("yy then p pastes a copy with new ids", () => {
    const { s, grid } = onCard();
    const r = press(s, "yyp");
    const kids = find(r.doc, grid)?.node.k ?? [];
    expect(kids).toHaveLength(5);
    expect(kids[1]?.id).not.toBe(kids[0]?.id);
    expect(kids[1]?.t).toEqual(kids[0]?.t);
    expect(r.sel).toBe(kids[1]?.id);
  });

  it(". repeats the last class change on a sibling", () => {
    const { s, grid } = onCard();
    const r = press(runPipeline(s, ":add r-md").state, "j.");
    const kids = find(r.doc, grid)?.node.k ?? [];
    expect(kids[0]?.t).toContain("r-md");
    expect(kids[1]?.t).toContain("r-md");
    expect(kids[2]?.t).not.toContain("r-md");
  });

  it("qa x q records a macro and @a plays it", () => {
    const { s } = onCard();
    const start = find(s.doc, s.sel)?.node.t.length ?? 0;
    const rec = press(s, "qaxq");
    expect(rec.vim.macros["a"]).toHaveLength(1);
    expect(find(rec.doc, rec.sel)?.node.t).toHaveLength(start - 1);
    const played = normalKey(press(rec, "@"), { key: "a" });
    expect(find(played.state.doc, played.state.sel)?.node.t).toHaveLength(start - 2);
    expect(played.logs.at(-1)?.text).toBe("played @a");
  });

  it("gr returns a run effect", () => {
    const r = normalKey(press(newState(), "g"), { key: "r" });
    expect(r.effects).toContainEqual({ kind: "run", screenId: null });
  });
});

describe("screen url", () => {
  it(":url a.com sets the address and u restores the old one", () => {
    const s0 = newState(sampleDoc());
    const old = s0.doc.screens[0]?.url;
    expect(old).toBe("sketchbook.app/gallery");
    const s1 = runPipeline(s0, ":url a.com").state;
    expect(s1.doc.screens[0]?.url).toBe("a.com");
    expect(normalKey(s1, { key: "u" }).state.doc.screens[0]?.url).toBe(old);
  });
});
