import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { FileNode, PropKind } from "@griddle/lang";
import { useEditor } from "../app/context";
import type { MenuEntry } from "../theme/Menu";
import { MenuButton } from "../theme/MenuButton";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { glyphOfKind, kindOf, nameOfKind } from "./animatable";
import { paintGrid, paintRuler, trackColor } from "./grid-draw";
import { GridGesture } from "./grid-gesture";
import { gridKey } from "./grid-keys";
import { CELL_W, ROW_H, RULER_H, clampFrame, contentSize, frameAtX, scrollToCell, visibleCells, type GridView } from "./grid-layout";
import type { TimelineController } from "./timeline-controller";
import { rootsOf, walk, type Owner } from "../model/tree";

/** The width of the track names column. */
const NAMES_W = 220;

/** Node id to node type, for the kind (and glyph) of each track. */
function nodeTypes(file: FileNode | null): Map<string, Parameters<typeof kindOf>[0]> {
  const out = new Map<string, Parameters<typeof kindOf>[0]>();
  if (file === null) return out;
  for (const d of file.decls) if (d.kind === "artboard" || d.kind === "prefab") walk(rootsOf(d as Owner), (n) => void out.set(n.id, n.nodeType));
  return out;
}

/** The playhead in the key area: a line in content coordinates, moved with a transform, so scrubbing never lays anything out. */
const Playhead = memo(function Playhead({ x }: { x: number }) {
  return <div className="tl-playhead" aria-hidden="true" style={{ transform: `translateX(${x}px)` }} />;
});

/**
 * The timeline: the track names with a type glyph and a remove button, the frame ruler, and the key grid (a canvas, painted for the
 * visible rows and frames only, with an ARIA grid whose one cell is the keyboard focus). Click or drag the ruler to scrub.
 */
export function TimelineBody({ ctl }: { ctl: TimelineController }) {
  const editor = useEditor();
  const tl = useSignalValue(ctl.active);
  const selected = useSignalValue(editor.animate.keys);
  const frame = useSignalValue(editor.animate.frame);
  const cell = useSignalValue(ctl.cell);
  const project = useSignalValue(editor.project);
  const file = useComputedValue(() => project.activeDoc.value?.file.value ?? null, [project]);
  const selection = useSignalValue(project.selection.items);
  const types = useMemo(() => nodeTypes(file), [file]);

  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLCanvasElement>(null);
  const ruler = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<GridView>({ scrollX: 0, scrollY: 0, width: 640, height: 160 });
  const [dpr, setDpr] = useState(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
  const viewRef = useRef(view);
  viewRef.current = view;
  const gesture = useMemo(() => new GridGesture(ctl, () => viewRef.current), [ctl]);
  const drag = useSignalValue(gesture.drag);
  const box = useSignalValue(gesture.box);
  const scrubbing = useRef(false);

  // The viewport: its size follows the element, and scrolling follows the scroller.
  useEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    const measure = () => {
      setDpr(window.devicePixelRatio || 1);
      setView((v) => (v.width === el.clientWidth && v.height === el.clientHeight && v.scrollX === el.scrollLeft && v.scrollY === el.scrollTop ? v : { scrollX: el.scrollLeft, scrollY: el.scrollTop, width: el.clientWidth, height: el.clientHeight }));
    };
    measure();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Paint the grid and the ruler whenever what they show changes.
  useEffect(() => {
    const c = grid.current;
    if (c === null || tl === null) return;
    const w = Math.round(view.width * dpr);
    const h = Math.round(view.height * dpr);
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext("2d");
    if (ctx !== null) paintGrid(ctx, dpr, view, { timeline: tl, selected, drag });
  }, [tl, selected, drag, view, dpr]);
  useEffect(() => {
    const c = ruler.current;
    if (c === null || tl === null) return;
    const w = Math.round(view.width * dpr);
    const h = Math.round(RULER_H * dpr);
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext("2d");
    if (ctx !== null) paintRuler(ctx, dpr, view, { frames: tl.frames, loop: tl.loop });
  }, [tl, view, dpr]);

  // The keyboard cell scrolls into view.
  useEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    const v = viewRef.current;
    const to = scrollToCell({ ...v, scrollX: el.scrollLeft, scrollY: el.scrollTop }, cell.frame, cell.track);
    if (to.scrollX !== el.scrollLeft) el.scrollLeft = to.scrollX;
    if (to.scrollY !== el.scrollTop) el.scrollTop = to.scrollY;
  }, [cell]);
  // The playhead too, while it plays.
  useEffect(() => {
    const el = scroller.current;
    if (el === null || !ctl.isPreviewing()) return;
    const x = frame * CELL_W;
    if (x < el.scrollLeft || x + CELL_W > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.max(0, x - 40);
  }, [ctl, frame]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (el === null) return;
    setView((v) => (v.scrollX === el.scrollLeft && v.scrollY === el.scrollTop ? v : { ...v, scrollX: el.scrollLeft, scrollY: el.scrollTop }));
  }, []);

  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = scroller.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    const el = scroller.current!;
    const p = local(e);
    // The scroll bars are not the grid.
    if (e.button !== 0 || p.x >= el.clientWidth || p.y >= el.clientHeight) return;
    el.focus();
    el.setPointerCapture?.(e.pointerId);
    gesture.down(p.x, p.y, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!gesture.active) return;
    const p = local(e);
    gesture.move(p.x, p.y);
  };
  const onUp = () => gesture.up();
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (gridKey(ctl, e)) {
      e.preventDefault();
      // The shell's own shortcuts (Space plays the scene, a letter picks a tool) must not also fire.
      e.stopPropagation();
    }
  };

  const scrubTo = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = tl;
    if (t === null) return;
    ctl.scrub(clampFrame(frameAtX(viewRef.current, e.clientX - r.left), t.frames));
  };

  if (tl === null) {
    return (
      <div className="tl-empty" role="status">
        <p>This file has no timelines.</p>
        <button type="button" className="btn sm" onClick={() => ctl.newTimeline()}>
          New timeline
        </button>
      </div>
    );
  }

  const size = contentSize(tl.frames, tl.tracks.length);
  const v = visibleCells(view, tl.frames, tl.tracks.length);
  const rows: number[] = [];
  for (let t = v.track0; t <= v.track1; t++) rows.push(t);
  const addable = ctl.addableTracks();
  const entries: MenuEntry[] = addable.map((a) => ({ kind: "item", id: `${a.node}|${a.prop}`, label: `${a.node} > ${a.prop}`, hint: nameOfKind(a.kind) }));
  const focusId = "tl-active-cell";
  const label = ctl.describeCell(cell);
  const playX = frame * CELL_W + Math.floor(CELL_W / 2) - 1;
  const hasSelection = selection.length > 0;

  return (
    <div className="tl-body">
      <div className="tl-names">
        <div className="tl-corner">
          <MenuButton
            label="Add track"
            entries={entries}
            searchable={entries.length > 8}
            disabled={entries.length === 0}
            onPick={(id) => {
              const [node, prop] = id.split("|");
              if (node !== undefined && prop !== undefined) ctl.addTrack(node, prop);
            }}
            className="btn sm"
          >
            + Track
          </MenuButton>
          {entries.length === 0 ? <span className="dim tl-hint">{hasSelection ? "all animated" : "select a node"}</span> : null}
        </div>
        <div className="tl-names-body" role="list" aria-label="Tracks" style={{ height: "100%" }}>
          {rows.map((t) => {
            const track = tl.tracks[t]!;
            const type = types.get(track.node);
            const kind: PropKind | null = type === undefined ? null : kindOf(type, track.prop);
            return (
              <div key={`${track.node}.${track.prop}`} role="listitem" aria-setsize={tl.tracks.length} aria-posinset={t + 1} className="tl-track" aria-current={cell.track === t ? "true" : undefined} style={{ top: t * ROW_H - view.scrollY }}>
                <span className="glyph" aria-hidden="true" title={kind === null ? undefined : nameOfKind(kind)} style={cell.track === t ? undefined : { color: trackColor(track.prop) }}>
                  {kind === null ? "!" : glyphOfKind(kind)}
                </span>
                <button type="button" className="tl-tname" title={`${track.node} > ${track.prop}${kind === null ? " (not animatable)" : `, ${nameOfKind(kind)}`}`} onClick={() => ctl.moveCell(t, editor.animate.frame.peek())}>
                  {track.node} <span className="dim">&gt;</span> {track.prop}
                </button>
                <button type="button" className="mini" aria-label={`Remove track ${track.node} ${track.prop}`} title="Remove track" onClick={() => ctl.removeTrack(t)}>
                  x
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <div className="tl-right">
        <div className="tl-ruler" style={{ height: RULER_H }} onPointerDown={(e) => {
          if (e.button !== 0) return;
          scrubbing.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          scrubTo(e);
        }} onPointerMove={(e) => scrubbing.current && scrubTo(e)} onPointerUp={() => (scrubbing.current = false)} onPointerCancel={() => (scrubbing.current = false)} data-testid="ruler">
          <canvas ref={ruler} aria-hidden="true" style={{ width: view.width, height: RULER_H }} />
          <div className="tl-playhead tl-playhead-ruler" aria-hidden="true" style={{ transform: `translateX(${playX - view.scrollX}px)` }} />
        </div>
        <div
          ref={scroller}
          className="tl-scroll"
          role="grid"
          aria-label={`Timeline ${tl.name}, ${tl.frames} frames at ${tl.fps} frames per second`}
          aria-rowcount={Math.max(1, tl.tracks.length)}
          aria-colcount={tl.frames}
          aria-activedescendant={focusId}
          aria-multiselectable="true"
          tabIndex={0}
          onScroll={onScroll}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => gesture.cancel()}
          onKeyDown={onKey}
          data-testid="key-grid"
        >
          <div className="tl-content" style={{ width: size.width, height: Math.max(size.height, 1) }}>
            <canvas ref={grid} className="tl-canvas" aria-hidden="true" style={{ width: view.width, height: view.height }} />
            <Playhead x={playX} />
            {box !== null ? <div className="tl-box" aria-hidden="true" style={{ left: Math.min(box.x0, box.x1) + view.scrollX, top: Math.min(box.y0, box.y1) + view.scrollY, width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }} /> : null}
            <div role="row" aria-rowindex={cell.track + 1}>
              <div
                id={focusId}
                role="gridcell"
                aria-colindex={cell.frame + 1}
                aria-selected={tl.tracks[cell.track]?.keys.some((k) => k.frame === cell.frame) === true && selected.has(`${cell.track}:${cell.frame}`)}
                aria-label={label}
                className="tl-cell"
                style={{ left: cell.frame * CELL_W, top: tl.tracks.length === 0 ? 0 : cell.track * ROW_H, width: CELL_W, height: ROW_H }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
