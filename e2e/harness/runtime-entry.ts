/**
 * Browser side of the runtime e2e tests. `e2e/runtime-player.spec.ts` bundles this file with esbuild (code splitting, so the
 * optional pieces of the player are chunks of their own, as they are in a real app), serves it from memory and calls
 * `window.griddleRuntime` through `page.evaluate`. Everything returned is JSON. Importing the element defines `<griddle-player>`.
 */
import { mount, type Player } from "../../packages/runtime/src/index";
import "../../packages/runtime/src/element";

/** What `start` takes. */
export interface StartOptions {
  /** URL of a `.grdb` bundle or a `.grd` file. */
  src: string;
  backend?: "auto" | "webgl2" | "canvas2d";
  fit?: "integer" | "contain" | "fixed";
  scale?: number;
  autoplay?: boolean;
  a11y?: boolean;
  /** Size of the stage in CSS px. */
  width?: number;
  height?: number;
}

/** What `start` reports. */
export interface Started {
  kind: string;
  scale: number;
  dpr: number;
  canvas: { w: number; h: number; cssW: string; cssH: string; role: string | null; label: string | null; imageRendering: string };
  errors: string[];
}

let player: Player | null = null;
const states: string[] = [];

function stage(width = 480, height = 320): HTMLElement {
  let el = document.getElementById("stage");
  if (el === null) {
    el = document.createElement("div");
    el.id = "stage";
    document.querySelector("main")!.append(el);
  }
  el.style.width = `${width}px`;
  el.style.height = `${height}px`;
  return el;
}

function describe(p: Player): Started {
  const canvas = p.canvas;
  return {
    kind: p.kind,
    scale: p.scale,
    dpr: window.devicePixelRatio,
    canvas: {
      w: canvas.width,
      h: canvas.height,
      cssW: canvas.style.width,
      cssH: canvas.style.height,
      role: canvas.getAttribute("role"),
      label: canvas.getAttribute("aria-label"),
      imageRendering: getComputedStyle(canvas).imageRendering,
    },
    errors: p.diagnostics.filter((d) => d.severity === "error").map((d) => `${d.code}: ${d.message}`),
  };
}

async function start(o: StartOptions): Promise<Started> {
  if (player !== null) destroy();
  states.length = 0;
  const el = stage(o.width, o.height);
  const p = await mount(el, o.src, {
    ...(o.backend === undefined ? {} : { backend: o.backend }),
    ...(o.fit === undefined ? {} : { fit: o.fit }),
    ...(o.scale === undefined ? {} : { scale: o.scale }),
    ...(o.autoplay === undefined ? {} : { autoplay: o.autoplay }),
    ...(o.a11y === undefined ? {} : { a11y: o.a11y }),
  });
  player = p;
  p.on("state", (e) => states.push(e.state));
  return describe(p);
}

function need(): Player {
  if (player === null) throw new Error("call start first");
  return player;
}

function destroy(): void {
  player?.destroy();
  player = null;
}

/** Pauses and advances `frames` fixed steps (1/60 s each), drawing each. Deterministic. */
function step(frames = 1): void {
  const p = need();
  for (let i = 0; i < frames; i++) p.step();
}

/** FNV-1a over the native-resolution pixels of the last frame. The same pixels give the same number on every backend. */
function hash(): number {
  const p = need();
  const s = p.scene;
  const px = new Uint32Array(s.width * s.height);
  p.backend.readNative(px);
  let h = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i]!, 0x01000193) >>> 0;
  return h;
}

/** What tests read that is not in the DOM. */
function facts(): { frame: number; hp: number; states: string[]; boxY: number | null; playing: boolean; settings: boolean; errors: string[]; liveCanvases: number } {
  const p = need();
  const box = p.scene.find("box");
  return {
    frame: p.scene.time.frame,
    hp: p.data("Player").hp as number,
    states: [...states],
    boxY: box === null ? null : p.scene.py[box.slot]!,
    playing: p.playing,
    settings: p.settings !== null,
    errors: p.diagnostics.filter((d) => d.severity === "error").map((d) => `${d.code}: ${d.message}`),
    liveCanvases: document.querySelectorAll("canvas").length,
  };
}

function setHp(v: number): void {
  need().data("Player").hp = v;
}

function fire(path: string): boolean {
  return need().fire(path);
}

function resize(width: number, height: number): Started {
  stage(width, height);
  window.dispatchEvent(new Event("resize"));
  return describe(need());
}

/** Mounts and destroys `n` times on the same stage, then reports what is left. */
async function cycles(o: StartOptions, n: number): Promise<{ canvases: number; mirrors: number; stageChildren: number; kinds: string[] }> {
  destroy();
  const kinds: string[] = [];
  for (let i = 0; i < n; i++) {
    const el = stage(o.width, o.height);
    const p = await mount(el, o.src, { ...(o.backend === undefined ? {} : { backend: o.backend }), autoplay: false });
    kinds.push(p.kind);
    p.step();
    p.destroy();
  }
  const el = document.getElementById("stage")!;
  return { canvases: document.querySelectorAll("canvas").length, mirrors: document.querySelectorAll(".griddle-a11y").length, stageChildren: el.childElementCount, kinds };
}

/** What the page offers the tests. */
export interface RuntimeHarness {
  start: typeof start;
  step: typeof step;
  hash: typeof hash;
  facts: typeof facts;
  setHp: typeof setHp;
  fire: typeof fire;
  resize: typeof resize;
  cycles: typeof cycles;
  destroy: typeof destroy;
}

declare global {
  interface Window {
    griddleRuntime: RuntimeHarness;
  }
}

window.griddleRuntime = { start, step, hash, facts, setHp, fire, resize, cycles, destroy };
