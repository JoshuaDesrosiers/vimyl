import "./studio.css";
import "./extra.css";
import { normalKey, serialize, BASE_CSS } from "@vimyl/core";
import { app, dispatch, log, onEffect, playIds, render, SAVEKEY } from "./store";
import { fit, zoomBy, setSpace, placeTag } from "./canvas";
import "./bar";
import "./panels";
import { closeRun, goBack, restart } from "./player";
import { runKey } from "./events";
import "./draw";
import "./layerdrag";

// Core canvas rules go first, so studio.css (copied from the mockup) still wins where both define a rule.
const baseStyle = document.createElement("style");
baseStyle.id = "base";
baseStyle.textContent = BASE_CSS;
document.head.prepend(baseStyle);

/* ── effects that don't belong to a module ── */
onEffect("play", () => {
  playIds(null, 2600);
  render();
});
onEffect("save", () => {
  try {
    localStorage.setItem(SAVEKEY, serialize(app.st.doc));
  } catch {
    log("this browser won't let the page save", "err");
  }
});
onEffect("focusCheat", () => document.getElementById("cq")?.focus());
/* `:e!` reloads the sample; the browser save goes too, so a reload doesn't bring it back. */
onEffect("reset", () => {
  try {
    localStorage.removeItem(SAVEKEY);
  } catch {
    /* no storage */
  }
});

/* ── global keys: player keys, zoom, then the normal-mode machine ── */
addEventListener("keydown", (e) => {
  if (app.run) {
    if (runKey(e)) return;
    if (e.key === "Escape") {
      closeRun();
      e.preventDefault();
    } else if (e.key === "Backspace") {
      goBack();
      e.preventDefault();
    } else if (e.key === "r" || e.key === "R") restart();
    return;
  }
  const tg = (e.target as HTMLElement).tagName;
  if (tg === "INPUT" || tg === "TEXTAREA" || tg === "SELECT") return;
  const mod = e.metaKey || e.ctrlKey;
  if (e.code === "Space") {
    setSpace(true);
    e.preventDefault();
    return;
  }
  if (mod && e.key === "0") {
    e.preventDefault();
    fit();
    return;
  }
  if (mod && (e.key === "=" || e.key === "+")) {
    e.preventDefault();
    zoomBy(1.25);
    return;
  }
  if (mod && e.key === "-") {
    e.preventDefault();
    zoomBy(0.8);
    return;
  }
  if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) return;
  const r = normalKey(app.st, { key: e.key, ctrl: mod, shift: e.shiftKey, alt: e.altKey });
  if (r.ok) {
    e.preventDefault();
    dispatch(r);
  }
});
addEventListener("keyup", (e) => {
  if (e.code === "Space") setSpace(false);
});


/* ── start ── */
log("Vimyl console · press :help for keys, gr to run the prototype");
render();
requestAnimationFrame(() => {
  fit();
  void document.fonts?.ready.then(() => {
    fit();
    placeTag();
  });
  playIds(null, 2600);
  render();
});

// Handle for scripted demos and probes: always in dev, and in a build only when the URL has ?demo.
if (import.meta.env.DEV || new URLSearchParams(location.search).has("demo")) {
  void Promise.all([import("@vimyl/core"), import("./canvas")]).then(([core, canvas]) => {
    Object.assign(window, { __V: { app, dispatch, render, core, setSel: canvas.setSel, fit: canvas.fit } });
  });
}
