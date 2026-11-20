import { describe, expect, it } from "vitest";
import { runPipeline } from "../cmd/commands";
import { paint, suggest, vocabFor } from "../cmd/suggest";
import { valid } from "../lang/validate";
import { renderScreen } from "../render/screen";
import { themeVars } from "../render/theme-vars";
import { addDrawnPath, addRole, applyColor, setRoleColor, setStyle } from "./edit";
import { fernwayDoc, find, newState } from "./model";
import type { EditorState, Screen } from "./model";
import { env } from "./user";

const fern = () => newState(fernwayDoc());

const must = (s: { ok: boolean; state: EditorState }): EditorState => {
  expect(s.ok).toBe(true);
  return s.state;
};

describe("studio support", () => {
  it("square buttons give --r-btn:3px", () => {
    const s = must(setStyle(fern(), { btn: "square" }));
    expect(themeVars(s.doc, false, false).vars).toContain("--r-btn:3px");
    expect(themeVars(fern().doc, false, false).vars).toContain("--r-btn:999px");
  });

  it("addRole makes bg-leaf valid and it renders", () => {
    const s0 = fern();
    expect(valid("bg-leaf", env(s0))).toBe(false);
    const s = must(addRole(s0, "leaf", "#3A9D5D"));
    expect(valid("bg-leaf", env(s))).toBe(true);
    const sc = { ...(s.doc.screens[0] as Screen), root: { id: "r", t: ["screen"], k: [{ id: "x", t: ["bg-leaf"], k: [] }] } };
    const r = renderScreen(sc, { doc: s.doc, run: null });
    expect(r.html).toContain("--c-leaf:#3A9D5D");
    expect(r.css).toContain("var(--c-leaf)");
  });

  it("setRoleColor changes --c-pri", () => {
    const s = must(setRoleColor(fern(), "light", "pri", "#112233"));
    expect(themeVars(s.doc, false, false).vars).toContain("--c-pri:#112233");
  });

  it("applyColor replaces bg-sky-500 with bg-rose-500", () => {
    const s0 = fern();
    const id = s0.sel as string;
    const node = (find(s0.doc, id) as { node: { t: string[] } }).node;
    node.t.push("bg-sky-500", "fg-ink");
    const s = must(applyColor(s0, [id], "bg-rose-500"));
    const t = (find(s.doc, id) as { node: { t: string[] } }).node.t;
    expect(t).toContain("bg-rose-500");
    expect(t).not.toContain("bg-sky-500");
    expect(t).toContain("fg-ink");
  });

  it("addDrawnPath adds the path and the node", () => {
    const s0 = fern();
    const host = s0.doc.screens[0]?.root.id as string;
    const pts: [number, number][] = [[10, 10], [30, 40], [60, 20], [90, 70]];
    const s = must(addDrawnPath(s0, { name: "", hostId: host, points: pts }));
    expect(s.doc.paths["stroke1"]?.vb).toMatch(/^0 0 \d+ \d+$/);
    const last = find(s.doc, host)?.node.k.at(-1);
    expect(last?.t[0]).toBe("path-stroke1");
    expect(last?.t.at(-1)).toBe("sw-3");
    expect(s.sel).toBe(last?.id);
    expect(addDrawnPath(s0, { name: "wave", hostId: host, points: [[1, 1]] }).ok).toBe(false);
  });

  it("suggest for bg-ro lists bg-rose-500", () => {
    const r = suggest({ text: "bg-ro", cursor: 5, mode: "edit", vocab: vocabFor(fern()) });
    expect(r.list.map((x) => x.k)).toContain("bg-rose-500");
    expect(r.list.length).toBeLessThanOrEqual(8);
  });

  it("paint marks zzz as k-bad", () => {
    const e = env(fern());
    const spans = paint("zzz md:p-4 > row", "edit", e);
    expect(spans.find((x) => x.text === "zzz")?.cls).toBe("k-bad");
    expect(spans.find((x) => x.text === "md:")?.cls).toBe("k-var");
    expect(spans.find((x) => x.text === "p-4")?.cls).toBe("k-space");
    expect(spans.find((x) => x.text === ">")?.cls).toBe("k-op");
  });

  it("vocabFor has Yours after a :def", () => {
    const s0 = fern();
    expect(vocabFor(s0)[0]?.[0]).not.toBe("Yours");
    const s = runPipeline(s0, ":def hero-card col gap-4 p-6").state;
    const g = vocabFor(s);
    expect(g[0]?.[0]).toBe("Yours");
    expect(g[0]?.[1]).toContainEqual(["hero-card", "Yours: col gap-4 p-6"]);
    expect(g.map((x) => x[0]).indexOf("Paths")).toBe(g.map((x) => x[0]).indexOf("Canvas") + 1);
  });
});
