// @vitest-environment happy-dom
import { act } from "react";
import axe from "axe-core";
import { beforeAll, describe, expect, it } from "vitest";
import { AssetsPanel } from "../panels/ListSections";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, settle } from "../test-utils";
import { encodePng, rgbaOf } from "./test-files";

// The action and the importer are lazy chunks in the app; load them once so the tests below do not wait on the module loader.
beforeAll(async () => {
  await import("./import-action");
  await import("./import-core");
});

const K = [0x1a, 0x1c, 0x2c, 255];
const W = [0xf4, 0xf4, 0xf4, 255];

/** Gives a file input a list of files and fires `change`, the way choosing files in the picker does. */
function choose(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, "files", { configurable: true, value: files });
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("the Import control in the Assets section (R5)", () => {
  it("imports chosen files, one command each, and lists the notes in words", async () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <AssetsPanel />);
    const doc = project.activeDoc.value!;
    const input = r.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toContain(".aseprite");
    expect(input.multiple).toBe(true);
    const good = encodePng(2, 1, rgbaOf([[K, W]]));
    const near = encodePng(2, 1, rgbaOf([[[27, 29, 45, 255], [244, 244, 244, 255]]]));
    choose(input, [new File([good], "one.png"), new File([near], "two.png")]);
    await settle();
    await settle();
    expect(doc.history.depth).toBe(2);
    expect(doc.text()).toContain("sprite one 2x1 palette=sweetie");
    expect(doc.text()).toContain("sprite two");
    // The asset list shows both.
    expect(r.container.textContent).toContain("one");
    expect(r.container.textContent).toContain("two");
    r.unmount();
  });

  it("shows why a file was refused, with a name for the list, and the palette menu changes how colors are mapped", async () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <AssetsPanel />);
    // The Assets "+" menu: "Import into a new palette" sets how colors map and opens the file picker.
    const input = r.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    let opened = 0;
    input.click = () => void opened++;
    click(r.container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!);
    await settle();
    click([...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === "Import into a new palette…")!);
    await settle();
    expect(editor.importPalette.value).toBe("new");
    expect(opened).toBe(1);
    choose(r.container.querySelector<HTMLInputElement>('input[type="file"]')!, [new File([Uint8Array.of(9, 9, 9)], "nope.png")]);
    await settle();
    await settle();
    const notes = r.container.querySelector('[aria-label="Import notes"]')!;
    expect(notes.textContent).toMatch(/Error: nope\.png is not a PNG or Aseprite file/);
    const v = (await axe.run(r.container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } })).violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`);
    expect(v).toEqual([]);
    flush(() => undefined);
    r.unmount();
  });
});
