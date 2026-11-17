// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { EditorView } from "@codemirror/view";
import { transform } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import * as engine from "@griddle/core";
import * as fx from "@griddle/fx";
import * as physics from "@griddle/physics";
import { Center } from "../center/Center";
import { repoFile } from "../model/test-ops";
import { compileScripts, type BuildResult, type ScriptBuilder } from "../play/script-build";
import { fakeCodeServices, hudEditor, prepareCodeMode, renderIn } from "../test-editor";
import { click, flush, settle } from "../test-utils";
import { codeEditorChunk, CodeView } from "./CodeView";
import { codeSessionOf, type CodeServices } from "./code-session";
import { classPosition, openComponent } from "./CodeEditorHost";
import { extractOne } from "./schema-extract";

const shared = { "@griddle/engine": engine, "@griddle/core": engine, "@griddle/physics": physics, "@griddle/fx": fx };

/** Services with the real esbuild and the real extraction, in this process, and no type service. */
function realServices(): CodeServices {
  const builder: ScriptBuilder = { build: (scripts): Promise<BuildResult> => compileScripts({ transform: (input, options) => transform(input, options) as never }, scripts) };
  return { ...fakeCodeServices(builder), schemas: { extract: async (modules, paths) => paths.map((p) => extractOne(modules, shared, p)) } };
}

const viewOf = (root: HTMLElement): EditorView => EditorView.findFromDOM(root.querySelector(".code-pane:not([hidden]) .cm-editor") as HTMLElement)!;
const type = (v: EditorView, from: number, to: number, insert: string): void => flush(() => v.dispatch({ changes: { from, to, insert } }));

describe("Code mode", () => {
  it("loads nothing of the code editor until the mode first opens (R4.2)", async () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <CodeView />);
    expect(r.container.innerHTML).toBe("");
    await settle();
    flush(() => editor.setMode("code"));
    expect(r.container.querySelector(".code-tabs")).not.toBeNull();
    await codeEditorChunk.load();
    await codeSessionOf(editor, fakeCodeServices());
    await settle();
    expect(r.container.querySelector(".cm-editor")).not.toBeNull();
    r.unmount();
  });

  it("typing in the .grd updates the scene after a pause; a syntax error keeps the last valid scene and lists the problem", async () => {
    const { editor, project } = hudEditor();
    await prepareCodeMode(editor);
    const r = renderIn(editor, <Center />);
    flush(() => editor.setMode("code"));
    await settle();
    const doc = project.activeDoc.value!;
    const v = viewOf(r.container);
    const text = v.state.doc.toString();
    const at = text.indexOf("sprite moon at 6,6") + "sprite moon at ".length;
    type(v, at, at + 3, "9,9");
    await vi.waitFor(() => expect(doc.text()).toContain("sprite moon at 9,9"), { timeout: 2000 });
    expect(doc.dirty.value).toBe(true);
    // A broken edit: the scene stays as it was and the Problems panel says what is wrong.
    const board = v.state.doc.toString().indexOf("artboard Hud 96x64") + "artboard Hud 96".length;
    type(v, board, board + 3, "");
    await vi.waitFor(() => expect(r.container.querySelector(".problems-h")!.textContent).toMatch(/[1-9]\d* error/), { timeout: 2000 });
    expect(doc.text()).toContain("sprite moon at 9,9");
    expect(doc.text()).toContain("artboard Hud 96x64");
    const first = r.container.querySelector(".problem")!;
    expect(first.textContent).toMatch(/error/);
    expect(first.textContent).toMatch(/hud\.grd:\d+:\d+/);
    // Clicking the problem puts the cursor there.
    click(first);
    expect(editor.codeGoto.value).toMatchObject({ path: "hud.grd" });
    await settle();
    expect(viewOf(r.container).state.selection.main.head).toBeGreaterThan(0);
    // Fixing it applies the text again.
    type(viewOf(r.container), board, board, "x64");
    await vi.waitFor(() => expect(r.container.querySelector(".problems-h")!.textContent).toMatch(/s0 errors/), { timeout: 2000 });
    r.unmount();
  });

  it("a script edit is the project's script text at once, and a new @field reaches the inspector's schema after the build", async () => {
    const { editor, project } = hudEditor();
    await prepareCodeMode(editor, realServices());
    const r = renderIn(editor, <Center />);
    flush(() => editor.setMode("code"));
    flush(() => editor.openScript("scripts/Pickup.ts"));
    await settle();
    const v = viewOf(r.container);
    const at = v.state.doc.toString().indexOf("export class Pickup extends Component {") + "export class Pickup extends Component {".length;
    type(v, at, at, "\n  @field({ min: 0, max: 5 }) bonus = 2;");
    expect(project.scripts.value.get("scripts/Pickup.ts")!.text).toContain("bonus = 2");
    await vi.waitFor(() => expect(project.registry.value.get("Pickup")!.fields.map((f) => f.key)).toContain("bonus"), { timeout: 5000 });
    r.unmount();
  });

  it("go to definition from a component type opens its script at the class; a built-in component says so", async () => {
    const { editor } = hudEditor();
    const session = await prepareCodeMode(editor).then(() => codeSessionOf(editor));
    openComponent(editor, session, "PlayerController");
    expect(editor.codeTab.value).toBe("scripts/PlayerController.ts");
    expect(editor.layout.mode.value).toBe("code");
    const text = readFileSync(repoFile("examples/scripts/PlayerController.ts"), "utf8");
    expect(editor.codeGoto.value).toMatchObject({ path: "scripts/PlayerController.ts", ...classPosition(text, "PlayerController") });
    const before = editor.codeGoto.value;
    openComponent(editor, session, "RigidBody");
    expect(editor.codeGoto.value).toBe(before);
    expect(classPosition("a\n  export class Foo extends X {}", "Foo")).toEqual({ line: 2, col: 16 });
    expect(classPosition("nothing", "Foo")).toEqual({ line: 1, col: 1 });
  });

  it("renaming a class offers to update the .grd references, and does it in one undoable step", async () => {
    const { editor, project } = hudEditor();
    await prepareCodeMode(editor, realServices());
    const session = await codeSessionOf(editor);
    await session.pipeline.flush();
    const doc = project.activeDoc.value!;
    expect(doc.text()).toContain("Pickup { }");
    const before = project.scripts.value.get("scripts/Pickup.ts")!.text;
    project.setScript("scripts/Pickup.ts", before.replace(/\bPickup\b/g, "Collectable"));
    await session.pipeline.flush();
    const ask = editor.confirmation.value!;
    expect(ask.title).toBe("Rename component");
    expect(ask.message).toContain("Pickup");
    expect(ask.message).toContain("1 reference");
    ask.onConfirm();
    expect(doc.text()).toContain("Collectable { }");
    expect(doc.text()).not.toContain("Pickup { }");
    expect(doc.history.undo()).toBe("Rename Pickup to Collectable");
    expect(doc.text()).toContain("Pickup { }");
  });

  it("New script component from the File menu command: the file and its tab, in Code mode too", async () => {
    const { editor, project } = hudEditor();
    flush(() => editor.setMode("code"));
    flush(() => editor.run("newScript"));
    const prompt = editor.prompt.value!;
    expect(prompt.title).toBe("New script component");
    expect(prompt.validate!("lower")).not.toBeNull();
    expect(prompt.validate!("Mover")).toBeNull();
    flush(() => prompt.onSubmit("Mover"));
    expect(project.scripts.value.get("scripts/Mover.ts")!.text).toContain("export class Mover extends Component");
    expect(project.activeDoc.value!.text()).toContain('script "./scripts/Mover.ts"');
    expect(editor.codeTab.value).toBe("scripts/Mover.ts");
  });

  it("saving flushes the text being typed and the build first", async () => {
    const { editor, project } = hudEditor();
    await prepareCodeMode(editor);
    const r = renderIn(editor, <Center />);
    flush(() => editor.setMode("code"));
    await settle();
    const v = viewOf(r.container);
    const at = v.state.doc.toString().indexOf("sprite moon at 6,6") + "sprite moon at ".length;
    type(v, at, at + 3, "4,4");
    // No pause has passed: the save asks for the parse itself.
    expect(project.activeDoc.value!.text()).toContain("sprite moon at 6,6");
    flush(() => editor.run("save"));
    expect(project.activeDoc.value!.text()).toContain("sprite moon at 4,4");
    r.unmount();
  });
});
