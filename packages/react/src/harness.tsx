/**
 * TEST-ONLY browser side of the React e2e test (`e2e/runtime-player.spec.ts` bundles this file). It renders `<Griddle />` to a
 * string as a server would, puts that markup in the page, hydrates it, and reports what happened. It lives here, and not in
 * `e2e/`, because React and `react-dom` are dependencies of this package.
 */
import { createElement, type ReactElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import type { Player } from "@griddle/runtime";
import { Griddle, type GriddleData } from "./index";

/** What `hydrate` reports. */
export interface Hydrated {
  serverHtml: string;
  /** The element the server markup had is the one the page keeps. */
  sameElement: boolean;
  /** Everything React logged as an error while hydrating (a mismatch would be here). */
  consoleErrors: string[];
  kind: string;
  canvases: number;
  mirrors: number;
}

let root: Root | null = null;
let current: Player | null = null;
let backendUsed: "auto" | "webgl2" | "canvas2d" = "auto";
const stateLog: string[] = [];

const view = (src: string, data?: GriddleData, extra: { backend?: "auto" | "webgl2" | "canvas2d"; onReady?: (p: Player) => void } = {}): ReactElement =>
  createElement(Griddle, {
    src,
    width: 480,
    height: 320,
    autoplay: false,
    ...(data === undefined ? {} : { data }),
    ...(extra.backend === undefined ? {} : { backend: extra.backend }),
    ...(extra.onReady === undefined ? {} : { onReady: extra.onReady }),
    onState: (e) => stateLog.push(e.state),
  });

/** Renders on the "server", hydrates in the page, and waits for the player. */
async function hydrate(src: string, backend: "auto" | "webgl2" | "canvas2d" = "auto"): Promise<Hydrated> {
  backendUsed = backend;
  const host = document.getElementById("react-root")!;
  const serverHtml = renderToString(view(src, { Player: { hp: 40 } }, { backend }));
  host.innerHTML = serverHtml;
  const server = host.firstElementChild;
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args.map(String).join(" "));
  try {
    const ready = new Promise<Player>((resolve) => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
      root = hydrateRoot(host, view(src, { Player: { hp: 40 } }, { backend, onReady: resolve }));
    });
    current = await ready;
  } finally {
    console.error = original;
  }
  return {
    serverHtml,
    sameElement: host.firstElementChild === server,
    consoleErrors: errors,
    kind: current.kind,
    canvases: host.querySelectorAll("canvas").length,
    mirrors: host.querySelectorAll(".griddle-a11y").length,
  };
}

/** Changes `data`: the player must take it without being rebuilt. Returns whether it is the same player afterwards. */
async function setData(src: string, hp: number): Promise<{ samePlayer: boolean; hp: number; progress: string | null }> {
  const before = current!;
  const canvas = before.canvas;
  root!.render(view(src, { Player: { hp } }, { backend: backendUsed }));
  await new Promise((r) => setTimeout(r, 50));
  before.step();
  const bar = document.querySelector('[role="progressbar"]');
  // The same canvas element in the page means the same player: a remount would have made a new one.
  return { samePlayer: document.querySelector("canvas") === canvas && canvas.isConnected, hp: before.data("Player").hp as number, progress: bar?.getAttribute("aria-valuenow") ?? null };
}

function unmount(): { canvases: number } {
  root?.unmount();
  root = null;
  current = null;
  return { canvases: document.querySelectorAll("canvas").length };
}

declare global {
  interface Window {
    griddleReact: { hydrate: typeof hydrate; setData: typeof setData; unmount: typeof unmount; states: () => string[] };
  }
}

window.griddleReact = { hydrate, setData, unmount, states: () => [...stateLog] };
