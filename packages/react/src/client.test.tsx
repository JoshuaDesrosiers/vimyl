// @vitest-environment happy-dom
/** Task 8, R5.1: mount once, diff `data` into the player, no remount on prop changes; hydration of the server markup. */
import { StrictMode, act, createRef } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GriddleHandle } from "./index";

interface Fake {
  setData: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  handlers: Record<string, ((...a: unknown[]) => void)[]>;
  target: unknown;
  options: Record<string, unknown>;
}

const made: Fake[] = [];
let failWith: { severity: string; code: string; message: string }[] | null = null;
let hold: Promise<void> | null = null;

vi.mock("@griddle/runtime", () => ({
  tryMount: async (target: unknown, _src: unknown, options: Record<string, unknown>) => {
    if (hold !== null) await hold;
    if (failWith !== null) return { ok: false, diagnostics: failWith };
    const handlers: Fake["handlers"] = { state: [], event: [] };
    const fake: Fake = {
      setData: vi.fn(),
      on: vi.fn((type: string, fn: (...a: unknown[]) => void) => {
        (handlers[type] ??= []).push(fn);
        return () => undefined;
      }),
      destroy: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      handlers,
      target,
      options,
    };
    made.push(fake);
    return { ok: true, player: fake, diagnostics: [] };
  },
}));

const { Griddle } = await import("./index");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root | undefined;
beforeEach(() => {
  made.length = 0;
  failWith = null;
  hold = null;
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r !== undefined) await act(async () => r.unmount());
  host.remove();
});

async function render(node: React.ReactElement): Promise<void> {
  const r = (root ??= createRoot(host));
  await act(async () => r.render(node));
}

describe("<Griddle /> on the client", () => {
  it("mounts once into its container, with the options it was given", async () => {
    await render(<Griddle src="/hud.grdb" artboard="Hud" backend="canvas2d" fit="contain" scale={3} autoplay={false} a11y={false} data={{ Player: { hp: 50 } }} width={480} height={320} />);
    expect(made).toHaveLength(1);
    expect(made[0]!.target).toBe(host.firstElementChild);
    expect((host.firstElementChild as HTMLElement).style.width).toBe("480px");
    expect(made[0]!.options).toMatchObject({ artboard: "Hud", backend: "canvas2d", fit: "contain", scale: 3, autoplay: false, a11y: false, data: { Player: { hp: 50 } } });
    expect(made[0]!.options["signal"]).toBeInstanceOf(AbortSignal);
  });

  it("changing data, callbacks and style does not remount; only the fields that changed are written", async () => {
    await render(<Griddle src="/hud.grdb" data={{ Player: { hp: 50, score: 1 } }} />);
    const player = made[0]!;
    await render(<Griddle src="/hud.grdb" data={{ Player: { hp: 50, score: 2 } }} style={{ opacity: 0.5 }} onState={() => undefined} />);
    await render(<Griddle src="/hud.grdb" data={{ Player: { hp: 10, score: 2 } }} />);
    await render(<Griddle src="/hud.grdb" data={{ Player: { hp: 10, score: 2 } }} />);
    expect(made).toHaveLength(1);
    expect(player.destroy).not.toHaveBeenCalled();
    expect(player.setData.mock.calls).toEqual([[{ Player: { score: 2 } }], [{ Player: { hp: 10 } }]]);
  });

  it("onState and onEvent are always the latest callbacks", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const event = vi.fn();
    await render(<Griddle src="/hud.grdb" onState={first} />);
    await render(<Griddle src="/hud.grdb" onState={second} onEvent={event} />);
    const player = made[0]!;
    player.handlers["state"]![0]!({ machine: "M", state: "low" });
    player.handlers["event"]![0]!("won", { score: 3 });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ machine: "M", state: "low" });
    expect(event).toHaveBeenCalledWith("won", { score: 3 });
  });

  it("data that changes while the player is still loading is applied when it is ready", async () => {
    let release!: () => void;
    hold = new Promise<void>((r) => (release = r));
    const ready = vi.fn();
    await render(<Griddle src="/hud.grdb" data={{ Player: { hp: 50 } }} onReady={ready} />);
    await render(<Griddle src="/hud.grdb" data={{ Player: { hp: 20 } }} onReady={ready} />);
    expect(made).toHaveLength(0);
    await act(async () => release());
    expect(made).toHaveLength(1);
    expect(made[0]!.options["data"]).toEqual({ Player: { hp: 50 } });
    expect(made[0]!.setData).toHaveBeenCalledWith({ Player: { hp: 20 } });
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["src", <Griddle key="s" src="/other.grdb" artboard="A" />],
    ["artboard", <Griddle key="a" src="/hud.grdb" artboard="B" />],
    ["backend", <Griddle key="b" src="/hud.grdb" artboard="A" backend="canvas2d" />],
    ["fit", <Griddle key="f" src="/hud.grdb" artboard="A" fit="fixed" />],
    ["scale", <Griddle key="c" src="/hud.grdb" artboard="A" scale={2} />],
  ])("a new %s mounts a new player and destroys the old one", async (_name, changed) => {
    await render(<Griddle src="/hud.grdb" artboard="A" />);
    const first = made[0]!;
    await render(changed);
    expect(made).toHaveLength(2);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(made[1]!.destroy).not.toHaveBeenCalled();
  });

  it("a bundle object is the source by identity; the same string again is the same source", async () => {
    const bundle = { v: 1 } as never;
    await render(<Griddle src={bundle} />);
    await render(<Griddle src={bundle} />);
    expect(made).toHaveLength(1);
    await render(<Griddle src={{ v: 1 } as never} />);
    expect(made).toHaveLength(2);
    await render(<Griddle src={new URL("https://example.com/a.grdb")} />);
    await render(<Griddle src={new URL("https://example.com/a.grdb")} />);
    expect(made).toHaveLength(3);
  });

  it("unmounting destroys the player, and unmounting before it is ready destroys it when it arrives", async () => {
    await render(<Griddle src="/hud.grdb" />);
    await act(async () => root!.unmount());
    expect(made[0]!.destroy).toHaveBeenCalledTimes(1);

    root = createRoot(host);
    let release!: () => void;
    hold = new Promise<void>((r) => (release = r));
    await act(async () => root!.render(<Griddle src="/hud.grdb" />));
    await act(async () => root!.unmount());
    await act(async () => release());
    expect(made).toHaveLength(2);
    expect(made[1]!.destroy).toHaveBeenCalledTimes(1);
  });

  it("StrictMode's mount, unmount, mount leaves exactly one live player", async () => {
    await render(
      <StrictMode>
        <Griddle src="/hud.grdb" />
      </StrictMode>,
    );
    const live = made.filter((f) => f.destroy.mock.calls.length === 0);
    expect(live).toHaveLength(1);
    expect(made.length - live.length).toBe(made.length - 1);
  });

  it("reports a player that could not start through onError, once", async () => {
    failWith = [{ severity: "error", code: "runtime/load-failed", message: "no" }];
    const onError = vi.fn();
    await render(<Griddle src="/hud.grdb" onError={onError} />);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]![0][0].code).toBe("runtime/load-failed");
  });

  it("autoplay changes play and pause the running player", async () => {
    await render(<Griddle src="/hud.grdb" autoplay />);
    const p = made[0]!;
    await render(<Griddle src="/hud.grdb" autoplay={false} />);
    expect(p.pause).toHaveBeenCalledTimes(1);
    await render(<Griddle src="/hud.grdb" autoplay />);
    expect(p.play).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(1);
  });

  it("a ref gives the running player", async () => {
    const ref = createRef<GriddleHandle>();
    await render(<Griddle ref={ref} src="/hud.grdb" />);
    expect(ref.current!.player).toBe(made[0]);
    await act(async () => root!.unmount());
    expect(ref.current).toBeNull();
  });
});

describe("hydration", () => {
  it("hydrates the server markup without a mismatch and then starts the player in the same element", async () => {
    const element = <Griddle src="/hud.grdb" width={480} height={320} className="hud" />;
    host.innerHTML = renderToString(element);
    const serverDiv = host.firstElementChild;
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await act(async () => {
      root = hydrateRoot(host, element);
    });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(host.firstElementChild).toBe(serverDiv);
    expect(made).toHaveLength(1);
    expect(made[0]!.target).toBe(serverDiv);
  });
});
