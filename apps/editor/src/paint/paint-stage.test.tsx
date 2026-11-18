// @vitest-environment happy-dom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { pointerSamples } from "../stage/pointer-samples";
import { Stage } from "../stage/Stage";
import { hudEditor, renderIn } from "../test-editor";
import { flush, key, keyUp, settle } from "../test-utils";

const noMount = { mount: async () => ({ ok: false as const, diagnostics: [] }) };

function stubCanvas(): () => void {
  const ctx = { fillStyle: "", globalAlpha: 1, fillRect: () => undefined, clearRect: () => undefined };
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  return () => void (HTMLCanvasElement.prototype.getContext = orig);
}

/** A pointermove that carries coalesced events, the way Chromium delivers a fast drag. */
function move(el: Element, x: number, y: number, coalesced?: { clientX: number; clientY: number }[]): void {
  const e = new MouseEvent("pointermove", { bubbles: true, cancelable: true, clientX: x, clientY: y });
  if (coalesced !== undefined) (e as unknown as { getCoalescedEvents: () => unknown }).getCoalescedEvents = () => coalesced;
  act(() => {
    el.dispatchEvent(e);
  });
}

describe("coalesced pointer events (R2.6)", () => {
  it("uses the coalesced events when there are several, the event itself otherwise, and survives a browser without the method", () => {
    const one = { clientX: 5, clientY: 6 };
    const xy = (list: readonly { clientX: number; clientY: number }[]) => list.map((s) => [s.clientX, s.clientY]);
    expect(xy(pointerSamples(one))).toEqual([[5, 6]]);
    expect(xy(pointerSamples({ ...one, getCoalescedEvents: () => [] }))).toEqual([[5, 6]]);
    expect(xy(pointerSamples({ ...one, getCoalescedEvents: () => [{ clientX: 1, clientY: 1 }] }))).toEqual([[5, 6]]);
    const batch = [{ clientX: 1, clientY: 1 }, { clientX: 2, clientY: 2 }, { clientX: 3, clientY: 3 }];
    expect(pointerSamples({ ...one, getCoalescedEvents: () => batch })).toEqual(batch);
  });

  it("the stage feeds every sample of a pointermove to the stroke, oldest first", async () => {
    const restore = stubCanvas();
    const { editor } = hudEditor();
    editor.stagePaint.value = true;
    const r = renderIn(editor, <Stage deps={noMount} />);
    flush(() => editor.stage.value!.model.setViewport(800, 500, 1));
    editor.setTool("pencil");
    const stage = editor.stage.value!;
    const spy = vi.spyOn(stage, "pointerMove");
    const view = r.container.querySelector("#stage-panel")!;
    move(view, 50, 50, [{ clientX: 50, clientY: 50 }, { clientX: 54, clientY: 52 }, { clientX: 60, clientY: 58 }]);
    expect(spy.mock.calls.map((c) => [c[0].x, c[0].y])).toEqual([[50, 50], [54, 52], [60, 58]]);
    move(view, 70, 70);
    expect(spy).toHaveBeenCalledTimes(4);
    await settle();
    r.unmount();
    restore();
  });
});

describe("the stage keeps the keyboard while a paint tool is active (R1.3)", () => {
  it("Space and the arrows are used by painting, and the tool letters are not typed into it", async () => {
    const restore = stubCanvas();
    const { editor } = hudEditor();
    editor.stagePaint.value = true;
    const r = renderIn(editor, <Stage deps={noMount} />);
    flush(() => editor.stage.value!.model.setViewport(800, 500, 1));
    const view = r.container.querySelector("#stage-panel") as HTMLElement;
    // With the select tool, arrows nudge nodes (nothing is selected here) and Space is left for play.
    expect(key(view, " ").defaultPrevented).toBe(false);
    flush(() => editor.setTool("pencil"));
    await editor.stage.value!.loadPaint();
    expect(key(view, "ArrowRight").defaultPrevented).toBe(true);
    expect(editor.paint.cursor.value).not.toBeNull();
    // No artboard is mounted here, so Space has nothing to paint, but it is still the painter's key.
    expect(key(view, " ").defaultPrevented).toBe(true);
    expect(keyUp(view, " ").defaultPrevented).toBe(false);
    expect(key(view, "x").defaultPrevented).toBe(false);
    await settle();
    r.unmount();
    restore();
  });
});
