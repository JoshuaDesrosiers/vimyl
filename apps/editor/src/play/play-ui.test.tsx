// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Center } from "../center/Center";
import { PlayTool } from "./PlayBar";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, settle } from "../test-utils";
import { IframeTransport } from "./iframe-transport";
import type { FromFrame } from "./protocol";

function stubCanvas(): () => void {
  const ctx = { fillStyle: "", globalAlpha: 1, fillRect: () => undefined, clearRect: () => undefined };
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  return () => void (HTMLCanvasElement.prototype.getContext = orig);
}

describe("play UI", () => {
  it("Play renders a sandboxed iframe without same-origin, hands its transport to the session, and Stop removes it", async () => {
    const restore = stubCanvas();
    const { editor } = hudEditor();
    editor.play.configure({ builder: { build: async () => ({ ok: true, modules: {}, diagnostics: [] }) } });
    const r = renderIn(editor, <><PlayTool /><Center /></>);
    flush(() => editor.stage.value!.model.setViewport(800, 500, 1));
    expect(r.container.querySelector("iframe")).toBeNull();
    const tool = r.container.querySelector('[aria-label="Play"]') as HTMLElement;
    expect(tool.getAttribute("aria-pressed")).toBe("false");
    const started = editor.play.start();
    await settle();
    await settle();
    const frame = r.container.querySelector("iframe") as HTMLIFrameElement;
    expect(frame).not.toBeNull();
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(frame.title).toContain("Play frame");
    expect(frame.style.width).toBe("672px");
    // The frame says it is ready, then answers the load.
    const post = frame.contentWindow!;
    const posted: unknown[] = [];
    post.postMessage = ((m: unknown) => void posted.push(m)) as never;
    window.dispatchEvent(new MessageEvent("message", { data: { t: "evil" }, source: post as never }));
    window.dispatchEvent(new MessageEvent("message", { data: { t: "ready" } satisfies FromFrame, source: window as never }));
    expect(posted).toEqual([]);
    window.dispatchEvent(new MessageEvent("message", { data: { t: "ready" } satisfies FromFrame, source: post as never }));
    await settle();
    await settle();
    const load = posted.find((m) => (m as { t: string }).t === "load") as { id: number } | undefined;
    expect(load).toBeDefined();
    window.dispatchEvent(new MessageEvent("message", { data: { t: "loaded", id: load!.id, ok: true, diagnostics: [], entities: 3 } satisfies FromFrame, source: post as never }));
    expect(await started).toBe(true);
    expect((r.container.querySelector('[aria-label="Stop playing"]') as HTMLElement).getAttribute("aria-pressed")).toBe("true");
    expect([...r.container.querySelectorAll(".float-bar button")].map((b) => b.textContent)).toEqual(["Keep changes", "Stop"]);
    click([...r.container.querySelectorAll(".float-bar button")].find((b) => b.textContent === "Stop")!);
    expect(editor.play.state.value).toBe("stopped");
    expect(r.container.querySelector("iframe")).toBeNull();
    await settle();
    r.unmount();
    restore();
  });

  it("the transport ignores messages from other windows and malformed ones", () => {
    const frame = document.createElement("iframe");
    document.body.appendChild(frame);
    const t = new IframeTransport(frame);
    const got: FromFrame[] = [];
    t.listen((m) => got.push(m));
    window.dispatchEvent(new MessageEvent("message", { data: { t: "ready" }, source: window as never }));
    window.dispatchEvent(new MessageEvent("message", { data: { t: "stats", ms: "x", ents: 1 }, source: frame.contentWindow as never }));
    window.dispatchEvent(new MessageEvent("message", { data: { t: "stats", ms: 1, ents: 1 }, source: frame.contentWindow as never }));
    expect(got).toEqual([{ t: "stats", ms: 1, ents: 1 }]);
    t.dispose();
    window.dispatchEvent(new MessageEvent("message", { data: { t: "stats", ms: 2, ents: 1 }, source: frame.contentWindow as never }));
    expect(got).toHaveLength(1);
    frame.remove();
  });
});
