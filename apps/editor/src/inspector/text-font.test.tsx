// @vitest-environment happy-dom
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parse, type FontNode, type SceneNode } from "@griddle/lang";
import { applyOp } from "../model/ops";
import { findNode } from "../model/tree";
import { patchesFor } from "../stage/patches";
import { TEST_REGISTRY } from "../model/test-ops";
import { hudEditor, renderIn } from "../test-editor";
import { flush, type as typeInto, key } from "../test-utils";
import { Inspector } from "./Inspector";
import { fontNames, setTextOps, setTextSizeOps, sharedTextSize } from "./node-props";

const FONT: FontNode = parse('griddle 1\nfont big 3x2 {\n  --- "A"\n  www\n  w.w\n}\n').file.decls[0] as FontNode;

function withFont(): ReturnType<typeof hudEditor> {
  const h = hudEditor();
  const doc = h.project.activeDoc.value!;
  expect(doc.run("Add font", [{ t: "insertDecl", index: 1, decl: FONT }])).toBe(true);
  return h;
}
const select = (project: ReturnType<typeof hudEditor>["project"], ...ids: string[]) =>
  flush(() => project.selection.set(ids.map((id) => ({ kind: "node" as const, owner: "Hud", id }))));
const textNode = (file: Parameters<typeof findNode>[0], id: string): SceneNode => findNode(file, { owner: "Hud", id })!;

describe("Inspector: the Text section (font and size)", () => {
  it("a text node has a Font select (built-in first, then the file's fonts) and a Size field; other nodes have neither", () => {
    const { editor, project } = withFont();
    const r = renderIn(editor, <Inspector />);
    select(project, "message");
    const section = r.container.querySelector('details[aria-label="Text"]')!;
    expect(section).not.toBeNull();
    expect(section.querySelector("summary")!.textContent).toBe("Text");
    const font = section.querySelector('select[aria-label="Font"]') as HTMLSelectElement;
    expect([...font.options].map((o) => o.value)).toEqual(["mite", "big"]);
    expect(font.value).toBe("mite");
    expect((section.querySelector('[aria-label="Size"]') as HTMLInputElement).value).toBe("1");
    select(project, "ghost");
    expect(r.container.querySelector('details[aria-label="Text"]')).toBeNull();
    r.unmount();
  });

  it("choosing a font and a size writes font= and size= into the file, one undo step each; the defaults write nothing", () => {
    const { editor, project } = withFont();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "message");
    const font = r.container.querySelector('select[aria-label="Font"]') as HTMLSelectElement;
    typeInto(font, "big");
    expect(doc.text()).toContain("align center color=y font=big bind Player.name");
    const size = r.container.querySelector('[aria-label="Size"]') as HTMLInputElement;
    typeInto(size, "3");
    key(size, "Enter");
    expect(doc.text()).toContain("font=big size=3 bind Player.name");
    typeInto(size, "99");
    key(size, "Enter");
    expect(doc.text()).toContain("size=8");
    typeInto(size, "1");
    key(size, "Enter");
    expect(doc.text()).not.toContain("size=");
    typeInto(font, "mite");
    expect(doc.text()).not.toContain("font=big");
    expect(doc.text()).not.toContain("font=");
    // Undo walks back: font=mite (none), size 1 (none), 8, 3, big.
    flush(() => editor.undo());
    expect(doc.text()).toContain("font=big");
    r.unmount();
  });

  it("several text nodes: equal sizes show the number, different ones an em dash", () => {
    const { editor, project } = withFont();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "message", "score");
    const size = r.container.querySelector('[aria-label="Size"]') as HTMLInputElement;
    expect(size.value).toBe("1");
    typeInto(size, "2");
    key(size, "Enter");
    expect(doc.text().match(/size=2/g)).toHaveLength(2);
    select(project, "message");
    typeInto(r.container.querySelector('[aria-label="Size"]') as HTMLInputElement, "4");
    key(r.container.querySelector('[aria-label="Size"]') as HTMLInputElement, "Enter");
    select(project, "message", "score");
    expect((r.container.querySelector('[aria-label="Size"]') as HTMLInputElement).value).toBe("");
    r.unmount();
  });

  it("a font name the file no longer declares stays visible, marked missing", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    expect(doc.run("Set font", setTextOps("Hud", [textNode(doc.file.value, "message")], "font", "font", "gone"))).toBe(true);
    select(project, "message");
    const font = r.container.querySelector('select[aria-label="Font"]') as HTMLSelectElement;
    expect([...font.options].map((o) => o.textContent)).toContain("gone (missing)");
    expect(font.value).toBe("gone");
    r.unmount();
  });

  it("has no axe violations with the Text section open", async () => {
    const { editor, project } = withFont();
    const r = renderIn(editor, <Inspector />);
    select(project, "message");
    const result = await axe.run(r.container, { rules: { region: { enabled: false } } });
    expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    r.unmount();
  });
});

describe("text size and font operations", () => {
  const doc = parse('griddle 1\nartboard A 8x8 {\n  text a at 1,1 "x" size=3 font=big\n  text b at 1,1 "y"\n}\n').file;
  const nodes = (): SceneNode[] => (doc.decls[0] as { nodes: SceneNode[] }).nodes;

  it("sharedTextSize: the common size, 1 when none writes one, null when they differ", () => {
    expect(sharedTextSize([nodes()[0]!])).toBe(3);
    expect(sharedTextSize([nodes()[1]!])).toBe(1);
    expect(sharedTextSize(nodes())).toBeNull();
    expect(sharedTextSize([])).toBe(1);
  });

  it("fontNames lists the built-in font and the declared ones", () => {
    expect(fontNames(doc)).toEqual(["mite"]);
    expect(fontNames(parse('griddle 1\nfont a 1x1 {\n  --- "A"\n  w\n}\nfont b 1x1 {\n  --- "A"\n  w\n}\n').file)).toEqual(["mite", "a", "b"]);
  });

  it("setTextSizeOps clamps to 1..8 and removes the property at 1; applying then undoing restores the file (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: -5, max: 20 }), fc.constantFrom("a", "b"), (n, id) => {
        const ops = setTextSizeOps("A", nodes().filter((x) => x.id === id), n);
        const r = applyOp(doc, ops[0]!);
        // Setting what the file already says (including removing a size the node never had) changes nothing, and the operation says so.
        if (r === null) {
          expect(sharedTextSize([nodes().find((x) => x.id === id)!])).toBe(Math.min(8, Math.max(1, n)));
          return;
        }
        const after = (r!.file.decls[0] as { nodes: SceneNode[] }).nodes.find((x) => x.id === id)!;
        const want = Math.min(8, Math.max(1, n));
        expect(sharedTextSize([after])).toBe(want);
        expect(after.props.size === undefined).toBe(want === 1);
        expect(applyOp(r!.file, r!.inverse)!.file).toEqual(doc);
      }),
    );
  });

  it("stage patches: size and font go to the live scene without a rebuild; going back to the default too", () => {
    const file = doc;
    const ctx = { owner: "A", file, registry: TEST_REGISTRY };
    expect(patchesFor(setTextSizeOps("A", [nodes()[1]!], 4), ctx)).toEqual([{ k: "tsize", id: "b", size: 4 }]);
    expect(patchesFor(setTextSizeOps("A", [nodes()[0]!], 1), ctx)).toEqual([{ k: "tsize", id: "a", size: 1 }]);
    expect(patchesFor(setTextOps("A", [nodes()[1]!], "font", "font", "big"), ctx)).toEqual([{ k: "str", id: "b", prop: "font", value: "big" }]);
    expect(patchesFor(setTextOps("A", [nodes()[0]!], "font", "font", "mite"), ctx)).toEqual([{ k: "str", id: "a", prop: "font", value: "" }]);
  });
});
