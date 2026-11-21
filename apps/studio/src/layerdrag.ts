import { find, moveNode, nameOf } from "@griddle/core";
import { $, app, dispatch } from "./store";
import { commitIfOpen } from "./bar";

/*
 * Drag rows in the layers panel to reorder the tree.
 * Drop on the top quarter of a row: before it. Bottom quarter: after it (or first inside, when it is open).
 * Middle: last inside it. Screen rows only take "inside".
 */

type Where = "before" | "after" | "inside";
const layersEl = $("#layers");
let down: { id: string; x: number; y: number; row: HTMLElement } | null = null;
let drag: { ghost: HTMLElement; line: HTMLElement; target: { id: string; where: Where } | null } | null = null;
let swallowClick = false;

const depth = (r: HTMLElement): number => +(r.style.getPropertyValue("--d") || 0);

/** True when `id` is `anc` or sits inside it. */
function within(id: string, anc: string): boolean {
  for (let f = find(app.st.doc, id); f; f = f.parent ? find(app.st.doc, f.parent.id) : null) if (f.node.id === anc) return true;
  return false;
}

layersEl.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const t = e.target as HTMLElement;
  if (t.closest("button,input")) return;
  const row = t.closest<HTMLElement>(".lrow");
  if (!row || row.classList.contains("scrrow")) return; // screen roots don't move
  down = { id: row.dataset.id ?? "", x: e.clientX, y: e.clientY, row };
});

function start(): void {
  if (!down) return;
  commitIfOpen();
  const f = find(app.st.doc, down.id);
  const ghost = document.createElement("div");
  ghost.className = "ldragghost";
  ghost.textContent = f ? nameOf(f.node) : "";
  const line = document.createElement("div");
  line.className = "ldrop";
  line.hidden = true;
  document.body.append(ghost, line);
  document.body.classList.add("ldragging");
  down.row.classList.add("dragging");
  drag = { ghost, line, target: null };
}

function clearMarks(): void {
  layersEl.querySelectorAll(".dropin").forEach((r) => r.classList.remove("dropin"));
  if (drag) drag.line.hidden = true;
}

function showLine(row: HTMLElement, atBottom: boolean): void {
  if (!drag) return;
  const r = row.getBoundingClientRect();
  const left = r.left + 8 + depth(row) * 14;
  Object.assign(drag.line.style, { left: left + "px", top: (atBottom ? r.bottom : r.top) - 1 + "px", width: Math.max(20, r.right - left - 6) + "px" });
  drag.line.hidden = false;
}

function track(e: PointerEvent): void {
  if (!drag || !down) return;
  drag.ghost.style.left = e.clientX + 12 + "px";
  drag.ghost.style.top = e.clientY + 8 + "px";
  // auto-scroll near the panel's edges
  const lr = layersEl.getBoundingClientRect();
  if (e.clientY < lr.top + 24) layersEl.scrollTop -= 10;
  else if (e.clientY > lr.bottom - 24) layersEl.scrollTop += 10;

  clearMarks();
  drag.target = null;
  const row = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("#layers .lrow");
  if (!row) return;
  const id = row.dataset.id ?? "";
  if (within(id, down.id)) return; // itself or its own subtree
  const r = row.getBoundingClientRect();
  const rel = (e.clientY - r.top) / r.height;
  let where: Where = row.classList.contains("scrrow") ? "inside" : rel < 0.28 ? "before" : rel > 0.72 ? "after" : "inside";
  let tgt = id;
  let lineRow = row;
  if (where === "after") {
    // An open row's children are drawn right below it: dropping there means "first inside".
    const next = row.nextElementSibling as HTMLElement | null;
    if (next && !next.classList.contains("scrrow") && depth(next) > depth(row)) {
      where = "before";
      tgt = next.dataset.id ?? "";
      lineRow = next;
      if (within(tgt, down.id)) return;
    }
  }
  drag.target = { id: tgt, where };
  if (where === "inside") row.classList.add("dropin");
  else showLine(lineRow, where === "after" && lineRow === row);
}

function end(commit: boolean): void {
  if (drag && down) {
    const t = drag.target;
    drag.ghost.remove();
    drag.line.remove();
    clearMarks();
    document.body.classList.remove("ldragging");
    down.row.classList.remove("dragging");
    swallowClick = true;
    setTimeout(() => (swallowClick = false), 0);
    const src = down.id;
    drag = null;
    down = null;
    if (commit && t) dispatch(moveNode(app.st, src, t.id, t.where));
    return;
  }
  down = null;
}

addEventListener("pointermove", (e) => {
  if (!down) return;
  if (!drag && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) start();
  if (drag) track(e);
});
addEventListener("pointerup", () => end(true));
addEventListener("pointercancel", () => end(false));
addEventListener(
  "keydown",
  (e) => {
    if (drag && e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      end(false);
    }
  },
  true,
);
// The click that ends a drag must not also select the row under the pointer.
layersEl.addEventListener(
  "click",
  (e) => {
    if (swallowClick) {
      e.stopPropagation();
      swallowClick = false;
    }
  },
  true,
);
