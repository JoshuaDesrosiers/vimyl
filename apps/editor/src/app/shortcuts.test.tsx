// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { shortcutFor, takesCommand } from "./shortcuts";
import { hudEditor, renderIn } from "../test-editor";
import { Shell } from "../layout/Shell";

const press = (target: Element, init: KeyboardEventInit): KeyboardEvent => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

describe("browser zoom stays the browser's outside the stage", () => {
  it("Ctrl +, - and 0 are stage commands, taken only when the stage has the keyboard", () => {
    const stage = document.createElement("div");
    stage.id = "stage-panel";
    const inner = document.createElement("canvas");
    stage.appendChild(inner);
    document.body.append(stage);
    for (const cmd of ["zoomIn", "zoomOut", "zoomFit"] as const) {
      expect(takesCommand(cmd, stage)).toBe(true);
      expect(takesCommand(cmd, inner)).toBe(true);
      expect(takesCommand(cmd, document.body)).toBe(false);
      expect(takesCommand(cmd, null)).toBe(false);
    }
    // Everything else is the editor's wherever it happens.
    expect(takesCommand("undo", document.body)).toBe(true);
    expect(takesCommand("save", null)).toBe(true);
    stage.remove();
  });

  it("the shell cancels Ctrl+= only on the stage; on the rest of the page the browser zooms (WCAG 1.4.4)", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <Shell left={<div />} center={<div id="stage-panel" tabIndex={0} />} inspector={<div id="insp" tabIndex={0} />} status={<div />} />);
    expect(shortcutFor({ key: "=", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false })).toBe("zoomIn");
    const stage = r.container.querySelector("#stage-panel")!;
    const insp = r.container.querySelector("#insp")!;
    for (const key of ["=", "+", "-", "0"]) {
      expect(press(stage, { key, ctrlKey: true }).defaultPrevented, `stage ${key}`).toBe(true);
      expect(press(insp, { key, ctrlKey: true }).defaultPrevented, `inspector ${key}`).toBe(false);
      expect(press(document.body, { key, metaKey: true }).defaultPrevented, `body ${key}`).toBe(false);
    }
    // Other shortcuts still work everywhere: Ctrl+S is cancelled so the browser does not save the page.
    expect(press(insp, { key: "s", ctrlKey: true }).defaultPrevented).toBe(true);
    r.unmount();
  });
});
