// @vitest-environment happy-dom
/**
 * Task 7: `<griddle-player>` (R4). The player itself is replaced by a fake here, so these tests are about the element:
 * attributes to options, `data-*` to view model values, events, restarting, and cleanup. `e2e/runtime-player.spec.ts` runs the
 * real thing in real browsers, inside a sandboxed iframe.
 */
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface FakePlayer {
  setData: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  handlers: Record<string, ((...a: unknown[]) => void)[]>;
  stage: unknown;
  source: unknown;
  options: Record<string, unknown>;
}
const made: FakePlayer[] = [];
let failWith: unknown[] | null = null;
let hold: Promise<void> | null = null;

vi.mock("./player", () => ({
  tryMount: async (stage: unknown, source: unknown, options: Record<string, unknown>) => {
    if (hold !== null) await hold;
    if ((options["signal"] as AbortSignal).aborted) return { ok: false, diagnostics: [{ code: "runtime/aborted" }] };
    if (failWith !== null) return { ok: false, diagnostics: failWith };
    const handlers: FakePlayer["handlers"] = {};
    const player: FakePlayer = {
      setData: vi.fn(),
      on: vi.fn((t: string, fn: (...a: unknown[]) => void) => {
        (handlers[t] ??= []).push(fn);
        return () => undefined;
      }),
      destroy: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      handlers,
      stage,
      source,
      options,
    };
    made.push(player);
    return { ok: true, player, diagnostics: [] };
  },
}));

const { GriddlePlayer, defineGriddlePlayer, parseDataAttribute } = await import("./element");

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

let el: InstanceType<typeof GriddlePlayer>;
beforeEach(() => {
  made.length = 0;
  failWith = null;
  hold = null;
  el = document.createElement("griddle-player") as InstanceType<typeof GriddlePlayer>;
});
afterEach(() => {
  el.remove();
  document.body.innerHTML = "";
});

describe("parseDataAttribute", () => {
  it("the first word is the view model, the rest the property", () => {
    expect(parseDataAttribute("data-player-hp")).toEqual({ view: "player", prop: "hp" });
    expect(parseDataAttribute("data-player-is-hurt")).toEqual({ view: "player", prop: "is-hurt" });
    expect(parseDataAttribute("data-hud_data-hp")).toEqual({ view: "hud_data", prop: "hp" });
  });
  it("is not a view model value: other attributes, a bare view model, an empty part", () => {
    for (const name of ["src", "data-player", "data-", "data--hp", "data-player-", "aria-label"]) expect(parseDataAttribute(name)).toBeNull();
  });
  it("property: for any `data-<a>-<b>` the parts come back, and `a` never contains a dash", () => {
    const word = fc.stringMatching(/^[a-z][a-z0-9_]{0,8}$/);
    fc.assert(
      fc.property(word, fc.array(word, { minLength: 1, maxLength: 3 }), (view, rest) => {
        const parsed = parseDataAttribute(`data-${view}-${rest.join("-")}`);
        expect(parsed).toEqual({ view, prop: rest.join("-") });
      }),
      { numRuns: 100 },
    );
  });
});

describe("<griddle-player> (R4)", () => {
  it("is defined by importing the module, once", () => {
    expect(customElements.get("griddle-player")).toBe(GriddlePlayer);
    defineGriddlePlayer();
    expect(customElements.get("griddle-player")).toBe(GriddlePlayer);
    expect(el).toBeInstanceOf(GriddlePlayer);
  });

  it("mounts the src into a stage in its shadow root, with the attributes as options (R4.1)", async () => {
    el.setAttribute("src", "hud.grdb");
    el.setAttribute("artboard", "Hud");
    el.setAttribute("backend", "canvas2d");
    el.setAttribute("fit", "contain");
    el.setAttribute("scale", "3");
    el.setAttribute("a11y", "off");
    document.body.append(el);
    await flush();
    expect(made).toHaveLength(1);
    const p = made[0]!;
    expect(p.source).toBe("hud.grdb");
    expect((p.stage as HTMLElement).className).toBe("stage");
    expect((p.stage as HTMLElement).getRootNode()).toBe(el.shadowRoot);
    expect(p.options).toMatchObject({ artboard: "Hud", backend: "canvas2d", fit: "contain", scale: 3, autoplay: true, a11y: false });
    expect(el.player).toBe(p);
  });

  it("ignores values it does not know (a bad backend, fit or scale)", async () => {
    el.setAttribute("src", "hud.grdb");
    el.setAttribute("backend", "vulkan");
    el.setAttribute("fit", "stretch");
    el.setAttribute("scale", "wide");
    document.body.append(el);
    await flush();
    const o = made[0]!.options;
    expect(o["backend"]).toBeUndefined();
    expect(o["fit"]).toBeUndefined();
    expect(o["scale"]).toBeUndefined();
  });

  it("does nothing without a src, and mounts when one is set", async () => {
    document.body.append(el);
    await flush();
    expect(made).toHaveLength(0);
    el.setAttribute("src", "hud.grdb");
    await flush();
    expect(made).toHaveLength(1);
  });

  it("data-* attributes become view model values at mount, and later changes are written (R4.2)", async () => {
    el.setAttribute("src", "hud.grdb");
    el.setAttribute("data-player-hp", "50");
    el.setAttribute("data-player-is-hurt", "");
    el.setAttribute("data-menu-open", "false");
    document.body.append(el);
    await flush();
    expect(made[0]!.options["data"]).toEqual({ player: { hp: "50", "is-hurt": "" }, menu: { open: "false" } });
    el.setAttribute("data-player-hp", "20");
    await flush();
    expect(made[0]!.setData).toHaveBeenCalledWith({ player: { hp: "20" } });
    expect(made).toHaveLength(1);
    el.removeAttribute("data-player-hp");
    el.setAttribute("class", "x");
    await flush();
    expect(made[0]!.setData).toHaveBeenCalledTimes(1);
  });

  it("emits griddle-ready, griddle-state and griddle-event as bubbling, composed CustomEvents (R4.3)", async () => {
    const seen: { type: string; detail: unknown; bubbles: boolean; composed: boolean }[] = [];
    for (const type of ["griddle-ready", "griddle-state", "griddle-event"]) {
      document.body.addEventListener(type, (e) => seen.push({ type, detail: (e as CustomEvent).detail, bubbles: e.bubbles, composed: e.composed }));
    }
    el.setAttribute("src", "hud.grdb");
    document.body.append(el);
    await flush();
    const p = made[0]!;
    p.handlers["state"]![0]!({ machine: "Hud_Logic", state: "low" });
    p.handlers["event"]![0]!("won", { score: 3 });
    expect(seen.map((s) => s.type)).toEqual(["griddle-ready", "griddle-state", "griddle-event"]);
    expect(seen[0]!.detail).toEqual({ player: p });
    expect(seen[1]).toEqual({ type: "griddle-state", detail: { machine: "Hud_Logic", state: "low" }, bubbles: true, composed: true });
    expect(seen[2]!.detail).toEqual({ name: "won", payload: { score: 3 } });
  });

  it("a player that cannot start fires griddle-error and rejects whenReady", async () => {
    failWith = [{ severity: "error", code: "runtime/load-failed", message: "404" }];
    const errors: unknown[] = [];
    el.addEventListener("griddle-error", (e) => errors.push((e as CustomEvent).detail));
    el.setAttribute("src", "missing.grdb");
    const ready = el.whenReady();
    document.body.append(el);
    await flush();
    expect(errors).toEqual([{ diagnostics: failWith }]);
    await expect(ready).rejects.toThrow("404");
    expect(el.player).toBeNull();
  });

  it("whenReady resolves with the player, now or later", async () => {
    el.setAttribute("src", "hud.grdb");
    const later = el.whenReady();
    document.body.append(el);
    await flush();
    expect(await later).toBe(made[0]);
    expect(await el.whenReady()).toBe(made[0]);
  });

  it("several attribute changes in one turn make one mount; a changed src restarts and destroys the old player", async () => {
    document.body.append(el);
    el.setAttribute("src", "a.grdb");
    el.setAttribute("artboard", "A");
    el.setAttribute("fit", "contain");
    await flush();
    expect(made).toHaveLength(1);
    el.setAttribute("src", "b.grdb");
    await flush();
    expect(made).toHaveLength(2);
    expect(made[0]!.destroy).toHaveBeenCalledTimes(1);
    expect(made[1]!.source).toBe("b.grdb");
  });

  it("autoplay changes play and pause without restarting", async () => {
    el.setAttribute("src", "hud.grdb");
    el.setAttribute("autoplay", "false");
    document.body.append(el);
    await flush();
    expect(made[0]!.options["autoplay"]).toBe(false);
    el.removeAttribute("autoplay");
    el.setAttribute("autoplay", "false");
    expect(made[0]!.play).toHaveBeenCalledTimes(1);
    expect(made[0]!.pause).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(1);
  });

  it("removing it from the page destroys the player; putting it back starts a new one", async () => {
    el.setAttribute("src", "hud.grdb");
    document.body.append(el);
    await flush();
    el.remove();
    expect(made[0]!.destroy).toHaveBeenCalledTimes(1);
    expect(el.player).toBeNull();
    document.body.append(el);
    await flush();
    expect(made).toHaveLength(2);
  });

  it("removing it before the player is ready releases the player when it arrives", async () => {
    let release!: () => void;
    hold = new Promise<void>((r) => (release = r));
    el.setAttribute("src", "hud.grdb");
    document.body.append(el);
    await flush();
    el.remove();
    release();
    await flush();
    // The fake `tryMount` reports an aborted mount; nothing is left running.
    expect(made).toHaveLength(0);
    expect(el.player).toBeNull();
  });

  it("takes a bundle object instead of src, and script modules for .grd source", async () => {
    const bundle = { v: 1 } as never;
    const scripts = { "./scripts/A.ts": { A: class {} } };
    el.bundle = bundle;
    el.scripts = scripts;
    document.body.append(el);
    await flush();
    expect(made[0]!.source).toBe(bundle);
    expect(made[0]!.options["scripts"]).toBe(scripts);
  });

  it("styles itself as a block so it has a size without any page CSS", async () => {
    el.setAttribute("src", "hud.grdb");
    document.body.append(el);
    await flush();
    const style = el.shadowRoot!.querySelector("style")!.textContent!;
    expect(style).toContain(":host{display:block");
    expect(style).toContain("image-rendering:pixelated");
  });
});
