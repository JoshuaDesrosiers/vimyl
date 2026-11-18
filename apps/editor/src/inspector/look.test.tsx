// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { patchesFor } from "../stage/patches";
import { TEST_REGISTRY } from "../model/test-ops";
import { hudEditor, renderIn } from "../test-editor";
import { flush, key, type as typeInto } from "../test-utils";
import { Inspector } from "./Inspector";
import { setBlendOps, setOpacityOps, sharedOpacity } from "./node-props";
import { findNode } from "../model/tree";

const select = (project: ReturnType<typeof hudEditor>["project"], ...ids: string[]) =>
  flush(() => project.selection.set(ids.map((id) => ({ kind: "node" as const, owner: "Hud", id }))));

describe("Inspector: the Look section (opacity and blend)", () => {
  it("writes opacity= and blend= into the file, and removes them at the defaults", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "ghost");
    const look = r.container.querySelector('details[aria-label="Look"]')!;
    expect(look).not.toBeNull();
    const opacity = look.querySelector('[aria-label="Opacity"]') as HTMLInputElement;
    expect(opacity.value).toBe("100");
    typeInto(opacity, "40");
    key(opacity, "Enter");
    expect(doc.text()).toMatch(/sprite ghost[^\n]*opacity=0\.4/);
    const blend = look.querySelector('select[aria-label="Blend mode"]') as HTMLSelectElement;
    expect([...blend.options].map((o) => o.value)).toEqual(["normal", "add", "multiply", "screen"]);
    typeInto(blend, "screen");
    expect(doc.text()).toMatch(/sprite ghost[^\n]*opacity=0\.4 blend=screen/);
    typeInto(blend, "normal");
    typeInto(opacity, "100");
    key(opacity, "Enter");
    expect(doc.text()).not.toMatch(/sprite ghost[^\n]*(opacity|blend)=/);
    r.unmount();
  });

  it("shows mixed opacity as empty, and the ops clamp and round", () => {
    const { project } = hudEditor();
    const file = project.activeDoc.value!.file.value;
    const a = findNode(file, { owner: "Hud", id: "ghost" })!;
    const b = { ...a, props: { ...a.props, opacity: { t: "num" as const, v: 0.5 } } };
    expect(sharedOpacity([a, b])).toBeNull();
    expect(sharedOpacity([a])).toBe(1);
    const ops = setOpacityOps("Hud", [a], 0.333);
    expect(ops[0]).toMatchObject({ key: "opacity", value: { t: "num", v: 0.33 } });
    expect(setOpacityOps("Hud", [a], 7)[0]).toMatchObject({ value: null });
    expect(setBlendOps("Hud", [a], "normal")[0]).toMatchObject({ value: null });
  });

  it("opacity and blend edits patch the running scene in place", () => {
    const { project } = hudEditor();
    const file = project.activeDoc.value!.file.value;
    const ghost = findNode(file, { owner: "Hud", id: "ghost" })!;
    const ctx = { owner: "Hud", file, registry: TEST_REGISTRY };
    expect(patchesFor(setOpacityOps("Hud", [ghost], 0.5), ctx)).toEqual([{ k: "opacity", id: "ghost", value: 0.5 }]);
    expect(patchesFor(setOpacityOps("Hud", [ghost], 1), ctx)).toEqual([{ k: "opacity", id: "ghost", value: 1 }]);
    expect(patchesFor(setBlendOps("Hud", [ghost], "add"), ctx)).toEqual([{ k: "str", id: "ghost", prop: "blend", value: "add" }]);
    expect(patchesFor(setBlendOps("Hud", [ghost], "normal"), ctx)).toEqual([{ k: "str", id: "ghost", prop: "blend", value: "normal" }]);
  });
});

describe("Inspector: size to text (`size fit`)", () => {
  it("the fit switch writes size fit pad=4,2, shows padding fields, and switches back to a fixed size", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "floor");
    const fit = () => r.container.querySelector<HTMLInputElement>(".fit-tog input")!;
    expect(fit().checked).toBe(false);
    flush(() => fit().click());
    expect(doc.text()).toMatch(/rect floor at 0,54 size fit pad=4,2/);
    expect(r.container.querySelector('[aria-label="padding x"]')).not.toBeNull();
    flush(() => fit().click());
    expect(doc.text()).toMatch(/rect floor at 0,54 size 32x16/);
    r.unmount();
  });
});
