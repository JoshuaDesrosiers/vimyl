import { addDrawnPath, PATHS } from "@griddle/core";
import { $, app, dispatch, log, toast, onEffect } from "./store";
import { commitIfOpen } from "./bar";

const ov = $("#drawOv");
const pathEl = ov.querySelector("path") as SVGPathElement;
const world = $("#world");
let D: { name: string; on: boolean; pts: [number, number][]; host: HTMLElement | null; base: HTMLElement | null } | null = null;

/** Opens the draw overlay; the stroke becomes `path-name`. */
export function startDraw(name: string): boolean {
  name = String(name || "").trim().replace(/^path-/, "");
  if (name && !/^[a-z][a-z0-9-]*$/.test(name)) {
    log("path names are lowercase, like squiggle", "err");
    return false;
  }
  if (name && PATHS[name]) {
    log(`${name} is a built-in path`, "err");
    return false;
  }
  commitIfOpen();
  D = { name, on: false, pts: [], host: null, base: null };
  pathEl.setAttribute("d", "");
  (ov.querySelector("b") as HTMLElement).textContent = name ? `Draw path-${name} on any screen` : "Draw a path on any screen";
  ov.hidden = false;
  log(`draw ${name ? "path-" + name : "a path"} on any screen · Esc cancels`);
  return true;
}
onEffect("draw", (e) => {
  if (e.kind === "draw") startDraw(e.name);
});

function endDraw(): void {
  ov.hidden = true;
  D = null;
}

ov.addEventListener("pointerdown", (e) => {
  if (!D || e.button !== 0) return;
  e.preventDefault();
  ov.style.pointerEvents = "none";
  const hit = document.elementsFromPoint(e.clientX, e.clientY);
  ov.style.pointerEvents = "";
  const dev = hit.find((x) => x.classList.contains("dev")) as HTMLElement | undefined;
  if (!dev || !world.contains(dev)) {
    toast("Start the stroke on a screen");
    return;
  }
  // Draw into the nearest positioned element, so at- coordinates line up.
  const nd = hit.find((x) => x.classList.contains("nd") && dev.contains(x)) as HTMLElement | undefined;
  let box: HTMLElement | null = nd ?? null;
  while (box && getComputedStyle(box).position === "static") {
    const up = box.parentElement?.closest<HTMLElement>(".nd") ?? null;
    box = up && dev.contains(up) ? up : null;
  }
  const root = dev.querySelector<HTMLElement>(":scope>.nd");
  const host = box ?? root;
  if (!host) return;
  D.on = true;
  D.host = host;
  D.base = getComputedStyle(host).position === "static" ? dev : host;
  D.pts = [[e.clientX, e.clientY]];
  ov.setPointerCapture(e.pointerId);
  pathEl.setAttribute("d", `M${e.clientX} ${e.clientY}`);
});
ov.addEventListener("pointermove", (e) => {
  if (!D || !D.on) return;
  const l = D.pts[D.pts.length - 1] as [number, number];
  if (Math.hypot(e.clientX - l[0], e.clientY - l[1]) < 2) return;
  D.pts.push([e.clientX, e.clientY]);
  pathEl.setAttribute("d", (pathEl.getAttribute("d") ?? "") + ` L${e.clientX} ${e.clientY}`);
});
ov.addEventListener("pointerup", () => {
  if (!D || !D.on || !D.base || !D.host) return;
  D.on = false;
  if (D.pts.length < 3) {
    toast("Too short. Draw a longer stroke.");
    pathEl.setAttribute("d", "");
    return;
  }
  const s = app.vp.s,
    base = D.base,
    br = base.getBoundingClientRect();
  const points = D.pts.map(([x, y]) => [(x - br.left) / s - base.clientLeft, (y - br.top) / s - base.clientTop] as [number, number]);
  const r = addDrawnPath(app.st, { name: D.name, hostId: D.host.dataset.id ?? "", points });
  endDraw();
  dispatch(r);
});
addEventListener(
  "keydown",
  (e) => {
    if (e.key === "Escape" && D) {
      endDraw();
      log("drawing cancelled");
      e.stopPropagation();
      e.preventDefault();
    }
  },
  true,
);
