/**
 * Entry of `play.html`, the page the editor loads into `<iframe sandbox="allow-scripts">`. It wires the browser to a
 * {@link FrameHost}: messages from the editor window in, messages to it out. The frame has an opaque origin: it cannot
 * read the editor's storage or DOM, and it only answers its parent.
 */
import * as engine from "@griddle/core";
import * as fx from "@griddle/fx";
import * as physics from "@griddle/physics";
import { browserHost, tryMount, type MountOptions } from "@griddle/runtime";
import { FrameHost } from "./frame-host";
import type { FromFrame } from "./protocol";

const container = document.getElementById("root");
if (container === null) throw new Error("play.html has no #root");

const send = (m: FromFrame): void => window.parent.postMessage(m, "*");
const base = browserHost();
let host: FrameHost | null = null;

// Time each frame of the player's loop: the cost of a frame (scripts, machines, physics, draw) is what the status bar shows.
const loop: MountOptions["host"] = {
  ...base,
  loop: {
    now: () => base.loop.now(),
    cancel: (h) => base.loop.cancel(h),
    request: (cb) =>
      base.loop.request((t) => {
        const t0 = performance.now();
        cb(t);
        if (host !== null) host.frameMs = performance.now() - t0;
      }),
  },
};

host = new FrameHost({
  container,
  send,
  mount: (target, input, options) => tryMount(target, input, options),
  modules: { "@griddle/engine": engine, "@griddle/core": engine, "@griddle/physics": physics, "@griddle/fx": fx },
  frame: (cb) => requestAnimationFrame(() => cb()),
  cancel: (h) => cancelAnimationFrame(h),
  mountOptions: { host: loop },
  now: () => performance.now(),
});

window.addEventListener("message", (e: MessageEvent) => {
  if (e.source !== window.parent) return;
  host?.handle(e.data);
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") send({ t: "escape" });
});
send({ t: "ready" });
