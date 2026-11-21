import { describe, expect, it } from "vitest";
import { applyAction, parseAction } from "../data/actions";
import type { Action } from "../data/actions";
import { startRun } from "../data/run";
import { fernwayDoc, sampleDoc, walk } from "../doc/model";
import type { Doc, Screen } from "../doc/model";
import type { Node } from "../types";
import { renderScreen } from "./screen";

const screenOf = (doc: Doc, root: Node): Screen => ({ id: "s", name: "T", dev: "mobile", w: 390, h: 844, x: 0, y: 0, root });
const node = (id: string, t: string[], k: Node[] = []): Node => ({ id, t, k });
const render = (root: Node, over: Partial<Doc> = {}, animIds?: Set<string>) => {
  const doc: Doc = { ...fernwayDoc(), ...over };
  return renderScreen(screenOf(doc, root), { doc, run: null, animIds });
};

describe("html render", () => {
  it("renders the sample Home screen with ids and theme variables", () => {
    const doc = fernwayDoc();
    const r = renderScreen(doc.screens[0] as Screen, { doc, run: null });
    expect(r.html).toContain('id="n-');
    expect(r.html).toContain("--c-pri");
    expect(r.html).not.toContain("undefined");
    expect(r.css).not.toContain("undefined");
  });

  it("renders the art sample with no undefined and hides the four panels while PANEL is 0", () => {
    const doc = sampleDoc();
    const r = renderScreen(doc.screens[0] as Screen, { doc, run: null });
    expect(r.html).not.toContain("undefined");
    expect(r.css).not.toContain("undefined");
    const panels: string[] = [];
    walk(doc, (n) => {
      if (n.t.some((t) => /^hidden\*PANEL!=[1234]$/.test(t))) panels.push(n.id);
    });
    expect(panels).toHaveLength(4);
    for (const id of panels) expect(r.hidden.has(id)).toBe(true);
  });

  it("shows the grid overlay in a run after click-toggle-GRID on the switch", () => {
    const doc = sampleDoc();
    const sc = doc.screens[0] as Screen;
    let grid = "";
    let sw: string[] = [];
    walk(doc, (n) => {
      if (n.t.includes("show*GRID")) grid = n.id;
      if (n.t.includes("click-toggle-GRID")) sw = n.t;
    });
    expect(grid).not.toBe("");
    expect(renderScreen(sc, { doc, run: null }).hidden.has(grid)).toBe(true);
    const act = parseAction((sw.find((t) => t.startsWith("click-")) ?? "").slice(6));
    expect(act).not.toBeNull();
    const started = startRun(doc, sc.id);
    const { run } = applyAction(act as Action, started, doc);
    expect(renderScreen(sc, { doc, run }).hidden.has(grid)).toBe(false);
  });

  it("puts hidden*!X in the hidden set", () => {
    const r = render(node("a", ["col"], [node("b", ["hidden*!X"])]));
    expect(r.hidden.has("b")).toBe(true);
    expect(r.hidden.has("a")).toBe(false);
  });

  it("writes a :hover rule for hov:bg-pri", () => {
    const r = render(node("a", ["hov:bg-pri"]));
    expect(r.css).toContain("#n-a:hover,#n-a.pv-hov{");
  });

  it("renders lo-fi text as bars", () => {
    const r = render(node("a", ['"Hello world"']), { lofi: true });
    expect(r.html).toContain('class="tx lo"');
    expect(r.html).not.toContain("Hello");
  });

  it("draws a path only when its id is in animIds", () => {
    const root = node("a", [], [node("p", ['path-"M0 0L10 10"', "draw"])]);
    expect(render(root).html).not.toContain("pth draw");
    expect(render(root, {}, new Set(["p"])).html).toContain("pth draw");
  });

  it("escapes <b> inside text", () => {
    const r = render(node("a", ['"<b>hi</b>"']));
    expect(r.html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(r.html).not.toContain("<b>");
  });

  it("gives animating lazy siblings an lz class and staggered --lz delays", () => {
    const root = node("a", [], [node("x", ["lazy"]), node("y", ["lazy"])]);
    const html = render(root, {}, new Set(["x", "y"])).html;
    expect(html.match(/class="nd lz"/g)).toHaveLength(2);
    const [x, y] = [...html.matchAll(/--lz:(\d+)ms/g)].map((m) => +(m[1] as string));
    expect(Math.abs((y as number) - (x as number))).toBeGreaterThanOrEqual(160);
  });

  it("keeps position:relative on lazy elements without animIds, but no lz", () => {
    const r = render(node("a", [], [node("x", ["lazy"])]));
    expect(r.html).not.toContain("lz");
    expect(r.css).toContain("position:relative");
  });

  it("renders a type-NAME element as a bind span in a run only", () => {
    const root = node("a", [], [node("x", ["type-NAME", '"Your name"'])]);
    const doc: Doc = { ...fernwayDoc() };
    const sc = screenOf(doc, root);
    expect(renderScreen(sc, { doc, run: startRun(doc) }).html).toContain('data-bind="NAME"');
    expect(renderScreen(sc, { doc, run: null }).html).not.toContain("data-bind");
  });});
describe("address bar", () => {
  const desk = (name: string, url?: string): Screen => {
    const doc = sampleDoc();
    return { ...(doc.screens[0] as Screen), name, ...(url ? { url } : { url: undefined }) } as Screen;
  };
  const html = (sc: Screen): string => renderScreen(sc, { doc: sampleDoc(), run: null }).html;

  it("shows the screen url on a desktop render", () => {
    expect(html(desk("Studio", "a.com/x&y"))).toContain('data-url="' + desk("Studio").id + '">a.com/x&amp;y</span>');
  });

  it("falls back to yoursite.com and the name slug", () => {
    expect(html(desk("Pricing Plans"))).toContain(">yoursite.com/pricing-plans</span>");
    expect(html(desk("Home"))).toContain(">yoursite.com</span>");
  });
});
