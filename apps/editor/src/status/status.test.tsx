// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { hudFile } from "../model/test-ops";
import { repoFile } from "../model/test-ops";
import { announce, liveMessage } from "../theme/announce";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush } from "../test-utils";
import { MemoryDraftStore } from "../io/idb";
import { NEW_PROJECT_TEXT, Session, browserEnv } from "../io/session";
import { Project } from "../model/project";
import { StatusBar } from "./StatusBar";
import { cursorLabel, nativeLabel, physicsLabel, problemLine, problemSummary, runLabel, toolHint, usesPhysics } from "./status-model";
import { TEST_REGISTRY } from "../model/test-ops";
import { artboardOf } from "../inspector/artboard-ops";

describe("status model", () => {
  it("names every run state in words", () => {
    expect(runLabel("stopped", new Map(), 0)).toBe("stopped");
    expect(runLabel("loading", new Map(), 0)).toBe("loading the scene");
    expect(runLabel("playing", new Map([["Hud_Logic", "idle"]]), 12)).toBe("playing · Hud_Logic: idle · 12 entities");
    expect(runLabel("playing", new Map(), 1)).toBe("playing · 1 entity");
  });
  it("summarizes problems and prints one line each", () => {
    expect(problemSummary([]).text).toBe("no problems");
    expect(problemSummary([{ severity: "error" }, { severity: "warning" }, { severity: "warning" }]).text).toBe("1 error, 2 warnings");
    expect(problemLine({ severity: "error", code: "grd/row-length", message: "row 3 is 11 chars, expected 12", span: { line: 12, col: 5, len: 1 } })).toBe("12:5 error [grd/row-length] row 3 is 11 chars, expected 12");
  });
  it("labels physics, resolution, cursor and hints", () => {
    const f = hudFile();
    const board = artboardOf(f, "Hud")!.board;
    expect(usesPhysics(f, "Hud", TEST_REGISTRY)).toBe(true);
    expect(usesPhysics(f, null, TEST_REGISTRY)).toBe(false);
    expect(physicsLabel(board, true)).toBe("physics rapier2d · 60 Hz fixed");
    expect(physicsLabel(board, false)).toBe("no physics");
    expect(nativeLabel(96, 64, 7)).toBe("native 96x64, integer upscale x7");
    expect(cursorLabel(null)).toBe("x -  y -");
    expect(cursorLabel({ x: 16, y: 48 })).toBe("x 16  y 48");
    expect(toolHint("design", true)).toContain("Esc stops");
    expect(toolHint("code", false)).toContain("read-only");
  });
  it("the blinking pip stops for reduced motion", () => {
    const css = readFileSync(repoFile("apps/editor/src/theme/tokens.css"), "utf8");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.pip\.blink \{ animation: none; \} \}/);
  });
});

describe("StatusBar", () => {
  it("shows the run state, the cursor, the frame time, physics and resolution", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <StatusBar />);
    expect(r.container.querySelector('[data-testid="run-state"]')!.textContent).toBe("stopped");
    expect(r.container.querySelector(".pip")!.className).toBe("pip");
    flush(() => (editor.cursor.value = { x: 3, y: 4 }));
    expect(r.container.querySelector('[data-testid="cursor"]')!.textContent).toBe("x 3  y 4");
    flush(() => (editor.stats.value = { ms: 0.5, entities: 12, backend: "webgl2", scale: 7, state: "" }));
    expect(r.container.querySelector('[data-testid="frame-ms"]')!.textContent).toBe("frame 0.50 ms");
    const text = r.container.textContent!;
    expect(text).toContain("physics rapier2d · 60 Hz fixed");
    expect(text).toContain("native 96x64, integer upscale x7");
    expect(text).toContain("no problems");
    r.unmount();
  });

  it("the pip blinks only while playing, and the machine state and entity count show", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <StatusBar />);
    flush(() => {
      editor.play.state.value = "playing";
      editor.play.machines.value = new Map([["Hud_Logic", "low"]]);
      editor.stats.value = { ...editor.stats.value, entities: 13 };
    });
    expect(r.container.querySelector(".pip")!.className).toBe("pip blink");
    expect(r.container.querySelector('[data-testid="run-state"]')!.textContent).toBe("playing · Hud_Logic: low · 13 entities");
    expect(r.container.querySelector(".pip")!.getAttribute("aria-hidden")).toBe("true");
    r.unmount();
  });

  it("the polite live region carries every announcement, the same message twice included", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <StatusBar />);
    const region = r.container.querySelector('[data-testid="live-region"]')!;
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    flush(() => announce("Saved hud.grd"));
    expect(region.textContent!.replace("\u200b", "")).toBe("Saved hud.grd");
    const first = region.textContent;
    flush(() => announce("Saved hud.grd"));
    expect(region.textContent).not.toBe(first);
    expect(liveMessage.value.replace("\u200b", "")).toBe("Saved hud.grd");
    r.unmount();
  });

  it("announces a new error once, lists the problems on request, and does not repeat old ones", async () => {
    const { editor, project } = hudEditor();
    const doc = project.activeDoc.value!;
    const r = renderIn(editor, <StatusBar />);
    const region = r.container.querySelector('[data-testid="live-region"]')!;
    flush(() => void doc.run("Break", [{ t: "setField", at: { owner: "Hud", id: "floor", index: 1 }, key: "width", value: { t: "str", v: "wide" } }]));
    // The problem list follows once the edits pause (150 ms).
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(region.textContent).toContain("1 error in hud.grd");
    expect(r.container.textContent).toContain("1 error");
    const btn = r.container.querySelector('button[aria-controls="problems-list"]') as HTMLElement;
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(r.container.querySelector("#problems-list")!.textContent).toContain("grd/field-type");
    const before = region.textContent;
    flush(() => void doc.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 20, y: 42 } }]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(region.textContent).toBe(before);
    r.unmount();
  });

  it("the page's session reports saves, opens and failures through announce", async () => {
    const env = browserEnv(window as never, new MemoryDraftStore(), announce);
    expect(env.announce).toBe(announce);
    const session = new Session(Project.fromFiles("hud", new Map([["main.grd", NEW_PROJECT_TEXT]])), { ...env, supportsDirectory: () => false, download: () => undefined });
    const r = renderIn(hudEditor().editor, <StatusBar />);
    await session.exportZip();
    flush(() => undefined);
    expect(liveMessage.value.replace("\u200b", "")).toBe("Downloaded hud.zip");
    r.unmount();
  });
});