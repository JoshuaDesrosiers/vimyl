import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent as RWheelEvent } from "react";
import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";
import { ConditionEditor } from "./ConditionEditor";
import { MachineController } from "./machine-controller";
import { ANY, ENTRY, SNAP, boxesOf, edgesOf, type Box, type EdgeGeom, type Pt } from "./machine-model";

const PAD = 40;

/** The arrowhead at the end of an edge, as a small filled triangle pointing along the last segment. */
function arrow(points: readonly Pt[]): string {
  const b = points[points.length - 1]!;
  const a = points[points.length - 2]!;
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  // Tip at b; two corners 7 back and 4 to each side.
  if (dx !== 0) return `${b.x},${b.y} ${b.x - dx * 7},${b.y - 4} ${b.x - dx * 7},${b.y + 4}`;
  return `${b.x},${b.y} ${b.x - 4},${b.y - dy * 7} ${b.x + 4},${b.y - dy * 7}`;
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}~` : s);

/** One state, or the Entry or Any meta node. */
const GraphNode = memo(function GraphNode({
  id,
  box,
  plays,
  meta,
  active,
  selected,
  initial,
  problems,
  connecting,
}: {
  id: string;
  box: Box;
  plays: readonly string[];
  meta: boolean;
  active: boolean;
  selected: boolean;
  initial: boolean;
  problems: string[];
  connecting: boolean;
}) {
  const name = id === ENTRY ? "Entry" : id === ANY ? "Any state" : id;
  const label = [`${meta ? "" : "State "}${name}`, initial ? "initial state" : "", plays.length > 0 ? `plays ${plays.join(", ")}` : meta ? "" : "plays no timeline", active ? "active now" : "", ...problems].filter(Boolean).join(", ");
  return (
    <g
      className={`mg-node${meta ? " meta" : ""}${active ? " active" : ""}${selected ? " sel" : ""}${connecting ? " connecting" : ""}`}
      data-node={id}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected}
      aria-current={active ? "true" : undefined}
      transform={`translate(${box.x} ${box.y})`}
    >
      {selected ? <rect className="shadow" x={3} y={3} width={box.w} height={box.h} /> : null}
      <rect className="body" x={0} y={0} width={box.w} height={box.h} strokeDasharray={meta ? "4 3" : undefined} />
      <text className="name" x={8} y={16}>
        {clip(name.toUpperCase(), 16)}
      </text>
      {initial && !meta ? (
        <text className="tag" x={box.w - 8} y={16} textAnchor="end">
          initial
        </text>
      ) : null}
      {active ? (
        <text className="tag" x={box.w - 8} y={box.h - 6} textAnchor="end">
          now
        </text>
      ) : null}
      {plays.map((p, i) => (
        <text key={p} className="play" x={8} y={34 + i * 16}>
          {clip(`> ${p}`, 18)}
        </text>
      ))}
      {problems.length > 0 ? (
        <g className="flag">
          <rect x={box.w - 18} y={-9} width={18} height={18} />
          <text x={box.w - 9} y={5} textAnchor="middle">
            !
          </text>
          <title>{problems.join("\n")}</title>
        </g>
      ) : null}
      <rect className="port" data-port={id} x={box.w - 5} y={Math.round(box.h / 2) - 5} width={10} height={10} />
    </g>
  );
});

/** One transition: its route, arrowhead, label with the trigger, and the order badge. */
const GraphEdge = memo(function GraphEdge({ e, text, order, selected, fired, label, problems }: { e: EdgeGeom; text: string; order: number; selected: boolean; fired: boolean; label: string; problems: string[] }) {
  const pts = e.points.map((p) => `${p.x},${p.y}`).join(" ");
  const w = Math.max(24, text.length * 7 + 8);
  return (
    <g className={`mg-edge${selected ? " sel" : ""}${fired ? " fired" : ""}${e.index < 0 ? " entry" : ""}`} data-edge={e.index} role={e.index < 0 ? undefined : "button"} tabIndex={e.index < 0 ? undefined : 0} aria-label={e.index < 0 ? undefined : `${label}${problems.length > 0 ? `, ${problems.join(", ")}` : ""}${fired ? ", last fired" : ""}`} aria-pressed={e.index < 0 ? undefined : selected} aria-hidden={e.index < 0 ? true : undefined}>
      <polyline className="hit" points={pts} />
      <polyline className="line" points={pts} />
      <polygon className="head" points={arrow(e.points)} />
      {e.index >= 0 ? (
        <g transform={`translate(${e.label.x} ${e.label.y})`}>
          <rect className="chip" x={-Math.round(w / 2)} y={-9} width={w} height={18} />
          <text className="chip-text" x={0} y={4} textAnchor="middle">
            {text}
          </text>
          <rect className="badge" x={-Math.round(w / 2) - 10} y={-9} width={18} height={18} />
          <text className="badge-text" x={-Math.round(w / 2) - 1} y={4} textAnchor="middle">
            {order}
          </text>
          {problems.length > 0 ? (
            <text className="chip-flag" x={Math.round(w / 2) + 8} y={4} textAnchor="middle">
              !
              <title>{problems.join("\n")}</title>
            </text>
          ) : null}
        </g>
      ) : null}
    </g>
  );
});

/**
 * The state machine graph: states, Entry and Any as boxes you drag, transitions as orthogonal lines with arrowheads, the order
 * badge and the trigger on each. Drag from the square on a box's right edge to another box to draw a transition. The active state
 * is inverted and the last transition that fired is thick while a preview or the game runs. Everything is a focusable element:
 * Tab cycles nodes and edges, arrows nudge a node, Enter edits, Delete removes.
 */
export function MachineGraph({ ctl }: { ctl: MachineController }) {
  const editor = useEditor();
  const m = useSignalValue(ctl.active);
  const layout = useSignalValue(ctl.layout);
  const selection = useSignalValue(ctl.selection);
  const editing = useSignalValue(ctl.editing);
  const rubber = useSignalValue(ctl.rubber);
  const problems = useSignalValue(ctl.problems);
  const live = useSignalValue(editor.animate.live);
  const connectFrom = useSignalValue(ctl.connectFrom);
  const svg = useRef<SVGSVGElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ kind: "node"; id: string; start: Pt; origin: Pt; moved: boolean } | { kind: "wire"; from: string } | { kind: "pan"; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  // The canvas is infinite: a view (pan in screen pixels, zoom) over graph space.
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  // React's onWheel is passive; the native listener lets the canvas keep the wheel from scrolling the page.
  useEffect(() => {
    const el = svg.current;
    if (el === null) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    el.addEventListener("wheel", stop, { passive: false });
    return () => el.removeEventListener("wheel", stop);
  });

  const boxes = useMemo(() => (m === null ? new Map<string, Box>() : boxesOf(m, layout)), [m, layout]);
  const edges = useMemo(() => (m === null ? [] : edgesOf(m, layout)), [m, layout]);
  if (m === null) return <p className="dim mg-empty">This file has no state machines. Add a machine to the .grd source in Code mode.</p>;

  const state = live.get(m.name);
  const toGraph = (e: { clientX: number; clientY: number }): Pt => {
    const r = svg.current!.getBoundingClientRect();
    return { x: Math.round((e.clientX - r.left - view.x) / view.z), y: Math.round((e.clientY - r.top - view.y) / view.z) };
  };
  /** Wheel and trackpad: pan; with Ctrl (or a pinch, which browsers send as Ctrl+wheel) zoom about the pointer. */
  const onWheel = (e: RWheelEvent<SVGSVGElement>) => {
    if (e.ctrlKey || e.metaKey) {
      const r = svg.current!.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setView((v) => {
        const z = Math.min(3, Math.max(0.25, v.z * Math.exp(-e.deltaY / 300)));
        return { z, x: mx - ((mx - v.x) * z) / v.z, y: my - ((my - v.y) * z) / v.z };
      });
    } else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
  };
  const nodeAt = (p: Pt): string | null => {
    for (const [id, b] of boxes) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return id;
    return null;
  };
  const targetOf = (el: Element | null): { node?: string; port?: string; edge?: number } => {
    const port = el?.closest("[data-port]")?.getAttribute("data-port");
    if (port !== null && port !== undefined) return { port };
    const node = el?.closest("[data-node]")?.getAttribute("data-node");
    if (node !== null && node !== undefined) return { node };
    const edge = el?.closest("[data-edge]")?.getAttribute("data-edge");
    if (edge !== null && edge !== undefined && Number(edge) >= 0) return { edge: Number(edge) };
    return {};
  };

  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const t = targetOf(e.target as Element);
    const p = toGraph(e);
    if (t.port !== undefined) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag({ kind: "wire", from: t.port });
      ctl.rubber.value = { from: t.port, to: p };
      return;
    }
    if (t.node !== undefined) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const origin = layout[t.node] ?? { x: 0, y: 0 };
      ctl.selection.value = { kind: "node", id: t.node };
      ctl.editing.value = null;
      setDrag({ kind: "node", id: t.node, start: p, origin, moved: false });
      return;
    }
    if (t.edge !== undefined) {
      ctl.selection.value = { kind: "edge", index: t.edge };
      ctl.editing.value = t.edge;
      return;
    }
    // Empty space: drag pans the canvas; a click without a drag clears the selection.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ kind: "pan", sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false });
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (drag === null) return;
    if (drag.kind === "pan") {
      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      if (!drag.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      if (!drag.moved) setDrag({ ...drag, moved: true });
      setView((v) => ({ ...v, x: drag.ox + dx, y: drag.oy + dy }));
      return;
    }
    const p = toGraph(e);
    if (drag.kind === "wire") {
      ctl.rubber.value = { from: drag.from, to: p };
      return;
    }
    const dx = p.x - drag.start.x;
    const dy = p.y - drag.start.y;
    if (!drag.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    if (!drag.moved) {
      editor.doc.peek()?.history.beginGesture(`graph:${drag.id}`);
      setDrag({ ...drag, moved: true });
    }
    ctl.moveNodeTo(drag.id, { x: drag.origin.x + dx, y: drag.origin.y + dy }, `graph:${drag.id}`);
  };
  const onUp = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag;
    setDrag(null);
    ctl.rubber.value = null;
    if (d === null) return;
    if (d.kind === "pan") {
      if (!d.moved) {
        ctl.selection.value = null;
        ctl.editing.value = null;
      }
      return;
    }
    if (d.kind === "wire") {
      const target = nodeAt(toGraph(e));
      if (target !== null) ctl.connect(d.from, target);
      return;
    }
    if (d.moved) editor.doc.peek()?.history.endGesture();
  };

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const t = targetOf(e.target as Element);
    const step = e.shiftKey ? SNAP * 4 : SNAP;
    if (t.node !== undefined) {
      const id = t.node;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const mv = arrows[e.key];
      if (mv !== undefined) {
        e.preventDefault();
        ctl.nudge(id, mv[0], mv[1]);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (connectFrom !== null) {
          ctl.connect(connectFrom, id);
          ctl.connectFrom.value = null;
        } else {
          ctl.selection.value = { kind: "node", id };
          if (id !== ENTRY && id !== ANY) ctl.askRename(id);
        }
      } else if ((e.key === "Delete" || e.key === "Backspace") && id !== ENTRY && id !== ANY) {
        e.preventDefault();
        ctl.removeState(id);
      } else if (e.key.toLowerCase() === "t") {
        e.preventDefault();
        ctl.startConnect(id);
      } else if (e.key.toLowerCase() === "i" && id !== ENTRY && id !== ANY) {
        e.preventDefault();
        ctl.setInitial(id);
      } else if (e.key === "Escape") ctl.connectFrom.value = null;
    } else if (t.edge !== undefined) {
      const i = t.edge;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        ctl.selection.value = { kind: "edge", index: i };
        ctl.editing.value = i;
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        ctl.removeTransition(i);
      } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        ctl.reorder(i, e.key === "ArrowUp" ? -1 : 1);
      }
    }
  };
  const onFocus = (e: React.FocusEvent<SVGSVGElement>) => {
    const t = targetOf(e.target as Element);
    if (t.node !== undefined) ctl.selection.value = { kind: "node", id: t.node };
    else if (t.edge !== undefined) ctl.selection.value = { kind: "edge", index: t.edge };
  };

  const popoverEdge = editing === null ? null : edges.find((x) => x.index === editing);
  const sel = selection;
  const lastFired = state?.transition ?? -1;

  return (
    <div className="mg-wrap" ref={wrap}>
      <svg
        ref={svg}
        className="mg"
        width="100%"
        height="100%"
        shapeRendering="crispEdges"
        style={{ cursor: drag?.kind === "pan" ? "grabbing" : undefined }}
        onWheel={onWheel}
        onDoubleClick={(e) => {
          if (e.target === svg.current) setView({ x: 0, y: 0, z: 1 });
        }}
        role="group"
        aria-label={`State machine ${m.name}. Tab moves between states and transitions. Arrow keys move a state, Enter edits, Delete removes, T starts a transition from the state, I makes it the initial state.`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          setDrag(null);
          ctl.rubber.value = null;
        }}
        onKeyDown={onKey}
        onFocus={onFocus}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
        <g className="edges">
          {edges.map((e) => {
            const t = e.index >= 0 ? m.transitions[e.index] : undefined;
            const text = t === undefined ? "" : MachineController.triggerLabel(t.trigger);
            const probs = e.index >= 0 ? (problems.edges.get(e.index) ?? []).map((p) => `${p.severity}: ${p.message}`) : [];
            return <GraphEdge key={`${e.index}:${e.from}:${e.to}`} e={e} text={clip(text, 28)} order={e.order} selected={sel?.kind === "edge" && sel.index === e.index} fired={e.index >= 0 && e.index === lastFired} label={ctl.describeEdge(e.index)} problems={probs} />;
          })}
          {rubber !== null && boxes.get(rubber.from) !== undefined ? (
            <polyline className="rubber" points={`${boxes.get(rubber.from)!.x + boxes.get(rubber.from)!.w},${boxes.get(rubber.from)!.y + Math.round(boxes.get(rubber.from)!.h / 2)} ${rubber.to.x},${rubber.to.y}`} />
          ) : null}
        </g>
        <g className="nodes">
          {[...boxes].map(([id, box]) => {
            const meta = id === ENTRY || id === ANY;
            const s = meta ? undefined : m.states.find((x) => x.name === id);
            const probs = (problems.nodes.get(id) ?? []).map((p) => `${p.severity}: ${p.message}`);
            return (
              <GraphNode
                key={id}
                id={id}
                box={box}
                meta={meta}
                plays={s?.plays.map((p) => p.name) ?? []}
                active={!meta && state?.state === id}
                selected={sel?.kind === "node" && sel.id === id}
                initial={m.initials[0]?.name === id}
                problems={probs}
                connecting={connectFrom === id}
              />
            );
          })}
        </g>
        </g>
      </svg>
      {popoverEdge !== null && popoverEdge !== undefined && editing !== null ? (
        <div className="mg-pop" style={{ left: Math.max(8, popoverEdge.label.x * view.z + view.x - 150), top: popoverEdge.label.y * view.z + view.y + 16 }} role="dialog" aria-label="Edit transition" onKeyDown={(e) => e.key === "Escape" && (ctl.editing.value = null)}>
          <ConditionEditor ctl={ctl} index={editing} onClose={() => {
            ctl.editing.value = null;
            // Back to the edge that was being edited.
            setTimeout(() => wrap.current?.querySelector<SVGGElement>(`[data-edge="${editing}"]`)?.focus(), 0);
          }} />
        </div>
      ) : null}
    </div>
  );
}
