// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ICON_SIZE, ICONS, iconPath, type IconName } from "../theme/icons";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, render, settle } from "../test-utils";
import { App } from "../app/App";
import { repoFile } from "../model/test-ops";
import { PixelIcon } from "../theme/PixelIcon";
import { Toolbar } from "./Toolbar";

const noMount = { mount: async () => ({ ok: false as const, diagnostics: [] }) };
const names = Object.keys(ICONS) as IconName[];

/** The ICONS table of design/mockup.html, parsed from the file. */
function mockupIcons(): Record<string, string[]> {
  const html = readFileSync(repoFile("design/mockup.html"), "utf8");
  const block = /const ICONS = \{([\s\S]*?)\n\};/.exec(html)![1]!;
  const out: Record<string, string[]> = {};
  for (const m of block.matchAll(/(\w+):\s*\[([^\]]+)\]/g)) out[m[1]!] = [...m[2]!.matchAll(/"([.#]+)"/g)].map((r) => r[1]!);
  return out;
}

describe("pixel icons", () => {
  it("every icon is a 9x9 grid of # and .", () => {
    for (const n of names) {
      const rows: readonly string[] = ICONS[n];
      expect(rows, n).toHaveLength(ICON_SIZE);
      for (const r of rows) expect(r, n).toMatch(/^[.#]{9}$/);
      expect(rows.join("").includes("#"), n).toBe(true);
    }
  });

  it("the thirteen mockup icons are copied cell for cell, and the new ones are all different from them", () => {
    const m = mockupIcons();
    expect(Object.keys(m).sort()).toEqual(["bind", "board", "bone", "bucket", "camera", "eraser", "nine", "pencil", "play", "rect", "script", "select", "text"]);
    for (const [k, rows] of Object.entries(m)) expect(ICONS[k as IconName], k).toEqual(rows);
    for (const n of ["picker", "line", "marquee", "mirrorX", "mirrorY", "frame", "stop"] as const) {
      expect(names).toContain(n);
      for (const rows of Object.values(m)) expect(ICONS[n]).not.toEqual(rows);
    }
    // All icons are pairwise distinct, so no two tools look alike.
    expect(new Set(names.map((n) => ICONS[n].join("|"))).size).toBe(names.length);
  });

  it("mirror X and mirror Y are mirror images across the diagonal, and both axes are symmetric", () => {
    const x = ICONS.mirrorX;
    const y = ICONS.mirrorY;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) expect(y[r]![c]).toBe(x[c]![r]);
    for (const row of x) expect(row).toBe([...row].reverse().join(""));
    for (let r = 0; r < 9; r++) expect(y[r]).toBe(y[8 - r]);
  });

  it("the path draws exactly the lit pixels: every # is covered once and no . is", () => {
    fc.assert(
      fc.property(fc.constantFrom(...names), (n) => {
        const covered = new Set<string>();
        for (const m of iconPath(n).matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
          const [x, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])];
          for (let i = 0; i < w; i++) {
            const k = `${x + i},${y}`;
            expect(covered.has(k)).toBe(false);
            covered.add(k);
          }
        }
        const lit = new Set<string>();
        ICONS[n].forEach((row, y) => [...row].forEach((ch, x) => ch === "#" && lit.add(`${x},${y}`)));
        expect(covered).toEqual(lit);
      }),
    );
  });

  it("PixelIcon renders crisp edges at a whole-pixel scale, in the current color, hidden from assistive technology", () => {
    const r = render(<PixelIcon name="pencil" />);
    const svg = r.container.querySelector("svg")!;
    expect(svg.getAttribute("shape-rendering")).toBe("crispEdges");
    expect(svg.getAttribute("width")).toBe("18");
    expect(svg.getAttribute("height")).toBe("18");
    expect(svg.getAttribute("viewBox")).toBe("0 0 9 9");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.querySelector("path")!.getAttribute("fill")).toBe("currentColor");
    r.rerender(<PixelIcon name="pencil" scale={2.6} />);
    expect(r.container.querySelector("svg")!.getAttribute("width")).toBe("27");
    r.rerender(<PixelIcon name="pencil" scale={0} />);
    expect(r.container.querySelector("svg")!.getAttribute("width")).toBe("9");
    r.unmount();
  });
});

describe("the toolbar buttons", () => {
  const tools = (root: ParentNode) => [...root.querySelectorAll<HTMLButtonElement>('.toolbar [role="group"][aria-label="Tools"] button.tool')];

  it("every tool button is an icon with an accessible name, a tooltip, and no text of its own", async () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <Toolbar extra={null} />);
    // Outside a drawing tab the select tool is implied and no tool shows; the tools appear in a sprite's tab.
    expect(tools(r.container)).toEqual([]);
    expect(editor.tool.value).toBe("select");
    flush(() => editor.openTab({ kind: "sprite", doc: editor.doc.value!.path, name: "ghost" }));
    const buttons = tools(r.container);
    expect(buttons.length).toBeGreaterThanOrEqual(10);
    for (const b of buttons) {
      const label = b.getAttribute("aria-label");
      expect(label, b.outerHTML).toBeTruthy();
      expect(b.title, label!).not.toBe("");
      expect(b.textContent, label!).toBe("");
      const icon = b.querySelector("svg.pxi");
      expect(icon, label!).not.toBeNull();
      expect(icon!.getAttribute("shape-rendering")).toBe("crispEdges");
    }
    // The old letters are gone.
    const text = buttons.map((b) => b.textContent).join("");
    for (const letter of ["V", "B", "E", "G", "I", "L", "R", "M", "MX", "MY", "FR"]) expect(text).not.toContain(letter);
    // Tooltips carry the shortcut.
    const title = (name: string) => r.container.querySelector<HTMLButtonElement>(`button[aria-label='${name}']`)!.title;
    expect(title("Select tool")).toBe("Select (V)");
    expect(title("Pencil tool")).toBe("Pencil (B)");
    expect(title("Fill tool")).toBe("Fill (G)");
    expect(title("Picker tool")).toBe("Picker (I)");
    expect(title("Line tool")).toBe("Line (L)");
    expect(title("Rectangle tool")).toBe("Rectangle (R)");
    expect(title("Select pixels tool")).toBe("Select pixels (M)");
    r.unmount();
  });

  it("each tool draws its own icon, and the groups are separated", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <Toolbar extra={null} />);
    flush(() => editor.openTab({ kind: "sprite", doc: editor.doc.value!.path, name: "ghost" }));
    const icons = tools(r.container).map((b) => b.querySelector("svg")!.getAttribute("data-icon"));
    expect(icons).toEqual(["select", "pencil", "eraser", "bucket", "picker", "line", "rect", "marquee", "mirrorX", "mirrorY", "frame"]);
    expect(new Set(icons).size).toBe(icons.length);
    expect(r.container.querySelectorAll('.toolbar [role="group"] > .tsep')).toHaveLength(4);
    r.unmount();
  });

  it("the pressed tool is marked aria-pressed, which the style sheet inverts (white fill, black icon)", async () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <Toolbar extra={null} />);
    const q = (name: string) => r.container.querySelector<HTMLButtonElement>(`button[aria-label='${name}']`)!;
    expect(r.container.querySelector("button[aria-label='Select tool']")).toBeNull();
    // Paint tools work in a sprite's drawing tab (which picks the pencil).
    flush(() => editor.openTab({ kind: "sprite", doc: editor.doc.value!.path, name: "ghost" }));
    click(q("Select tool"));
    expect(q("Pencil tool").getAttribute("aria-pressed")).toBe("false");
    click(q("Pencil tool"));
    expect(q("Pencil tool").getAttribute("aria-pressed")).toBe("true");
    expect(q("Select tool").getAttribute("aria-pressed")).toBe("false");
    click(q("Mirror X"));
    expect(q("Mirror X").getAttribute("aria-pressed")).toBe("true");
    click(q("Mirror X"));
    expect(q("Mirror X").getAttribute("aria-pressed")).toBe("false");
    await settle();
    r.unmount();
    const css = readFileSync(repoFile("apps/editor/src/theme/tokens.css"), "utf8");
    // Light theme: the pressed tool is an accent tint (the selection colors), not an inverted block.
    expect(css).toMatch(/\.tool\[aria-pressed="true"\]\s*\{[^}]*background:\s*var\(--sel\)[^}]*color:\s*var\(--sel-fg\)/);
    expect(css).toMatch(/\.pxi\s*\{[^}]*crispEdges/);
  });

  it("the play tool shows a play icon, then a stop icon while playing, and keeps its name", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <App editor={editor} stageDeps={noMount} />);
    const play = () => r.container.querySelector<HTMLButtonElement>("button.tool[aria-label='Play'], button.tool[aria-label='Stop playing']")!;
    expect(play().querySelector("svg")!.getAttribute("data-icon")).toBe("play");
    expect(play().textContent).toBe("");
    flush(() => void (editor.play.state.value = "playing"));
    expect(play().getAttribute("aria-label")).toBe("Stop playing");
    expect(play().querySelector("svg")!.getAttribute("data-icon")).toBe("stop");
    flush(() => void (editor.play.state.value = "stopped"));
    r.unmount();
  });
});

describe("the style sheet matches the mockup's title bar, toolbar and stage", () => {
  const css = readFileSync(repoFile("apps/editor/src/theme/tokens.css"), "utf8");
  const mock = readFileSync(repoFile("design/mockup.html"), "utf8");
  const token = (text: string, name: string) => new RegExp(`--${name}:\\s*(url\\("[^"]+"\\));`).exec(text)![1]!;

  it("--diag is the mockup's diagonal-line pattern and the stage uses it at 8px", () => {
    // Same diagonal as the mockup; the light theme draws it in a faint dark instead of white.
    const shape = (t: string) => t.replace(/fill='%23[0-9a-f]+'/i, "").replace(/fill-opacity='[.\d]+'/, "");
    expect(shape(token(css, "diag"))).toBe(shape(token(mock, "diag")));
    expect(css).toMatch(/\.stage\s*\{[^}]*background-image:\s*var\(--diag\);\s*background-size:\s*8px 8px/);
    expect(css).not.toMatch(/\.stage\s*\{[^}]*var\(--d12\)/);
  });

  it("the title bar is a flex row whose items fill the bar's height, with 14px padding, the File button included", () => {
    expect(css).toMatch(/\.titlebar\s*\{[^}]*align-items:\s*stretch/);
    expect(css).toMatch(/\.ftab\s*\{[^}]*align-items:\s*center[^}]*padding:\s*0 14px/);
    expect(css).toMatch(/\.menu-wrap\s*\{[^}]*display:\s*flex[^}]*align-items:\s*stretch/);
    expect(css).toMatch(/\.titlebar \.saved\s*\{[^}]*padding:\s*0 14px/);
  });

  it("the File menu button is a flex item of the title bar, in the same class as the file tabs", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <App editor={editor} stageDeps={noMount} />);
    const file = r.container.querySelector<HTMLButtonElement>('.titlebar button[aria-haspopup="menu"]')!;
    expect(file.textContent).toBe("File");
    expect(file.classList.contains("ftab")).toBe(true);
    const wrap = file.parentElement!;
    expect(wrap.classList.contains("menu-wrap")).toBe(true);
    expect(wrap.parentElement!.classList.contains("titlebar")).toBe(true);
    // The wrapper is not an inline-block (which would sit at the top edge of the bar).
    expect(wrap.style.display).not.toBe("inline-block");

    r.unmount();
  });
});
