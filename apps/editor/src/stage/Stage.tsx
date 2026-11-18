import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { signal, type ReadonlySignal } from "@preact/signals-react";
import type { FileNode } from "@griddle/lang";

/** The fallback file signal while no document is open (hooks must not be conditional). */
const NO_FILE = signal<FileNode | null>(null);
import { useEditor } from "../app/context";
import { TOOL_LABELS } from "../paint/tools";
import { useSignalValue } from "../theme/use-signal";
import { paintOverlay } from "./overlay";
import { pointerSamples, type CoalescingEvent } from "./pointer-samples";
import { attachStageGestures } from "./pinch";
import { StageController, type ControllerDeps, type StagePointer } from "./stage-controller";

/** What a test may replace in how the stage mounts the runtime. */
export type StageDepsOverride = Partial<Pick<ControllerDeps, "mount" | "mountOptions">>;

/** True when the user asked for less motion (`prefers-reduced-motion`). Feature-detected, and it follows changes. */
export function usePrefersReducedMotion(): boolean {
  const query = typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const [reduced, setReduced] = useState(query?.matches ?? false);
  useEffect(() => {
    if (query === null) return;
    const on = () => setReduced(query.matches);
    query.addEventListener?.("change", on);
    return () => query.removeEventListener?.("change", on);
  }, [query]);
  return reduced;
}

/**
 * The stage: the artboard through the real runtime, with the selection, handles, grid and collider overlay on top.
 *
 * - Ctrl+wheel and the space bar zoom in whole steps; Space+drag or the middle mouse button pans.
 * - Click selects the topmost node, Shift or Ctrl adds, a drag moves the selection in whole pixels, handles resize.
 * - The stage takes the keyboard: arrow keys move the selection one pixel (Shift: eight).
 */
export function Stage({ deps: extra }: { deps?: StageDepsOverride } = {}) {
  const editor = useEditor();
  const viewRef = useRef<HTMLDivElement>(null);
  const surfaces = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();

  const stage = useMemo(() => {
    const deps: ControllerDeps = {
      createSurface: () => {
        const el = document.createElement("div");
        el.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%";
        return el;
      },
      attach: (s) => surfaces.current?.appendChild(s),
      detach: (s) => s.remove(),
      schedule: (fn) => (typeof requestAnimationFrame === "function" ? void requestAnimationFrame(() => fn()) : void setTimeout(fn, 0)),
      ...extra,
    };
    return new StageController(editor, deps);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  useEffect(() => {
    const stop = stage.start();
    editor.stage.value = stage;
    return () => {
      if (editor.stage.peek() === stage) editor.stage.value = null;
      stop();
    };
  }, [stage, editor]);

  // Ctrl+wheel (a trackpad pinch), Safari's gesture events and a two-finger touch pinch zoom the stage and nothing else: the wheel
  // listener has to be non-passive to cancel the browser's own page zoom, which React's delegated onWheel cannot do.
  useEffect(() => {
    const el = viewRef.current;
    if (el === null) return;
    return attachStageGestures(el, {
      target: stage.model,
      zoomStep: (dir, at) => void stage.wheel({ x: at.x, y: at.y, button: 0, shift: false, ctrl: true }, -dir, true),
      endGesture: () => stage.pointerUp(),
    });
  }, [stage]);

  // The stage's size and the device pixel ratio feed the zoom and the fit.
  useEffect(() => {
    const el = viewRef.current;
    if (el === null) return;
    const measure = () => stage.model.setViewport(el.clientWidth, el.clientHeight, window.devicePixelRatio || 1);
    measure();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [stage]);

  const board = useSignalValue(stage.model.board);
  const view = useSignalValue(stage.model.view);
  const art = useSignalValue(stage.model.artboard);
  const tick = useSignalValue(stage.tick);
  const grid = useSignalValue(stage.model.grid);
  const colliders = useSignalValue(stage.model.colliders);
  const project = useSignalValue(editor.project);
  const selection = useSignalValue(project.selection.items);
  const problem = useSignalValue(stage.problem);
  const owner = useSignalValue(project.activeOwner);
  const preset = useSignalValue(editor.preset);
  const tool = useSignalValue(editor.tool);
  const pixelCursor = useSignalValue(editor.paint.cursor);
  const pixelSelection = useSignalValue(editor.paint.selection);
  const onion = useSignalValue(editor.animate.ghosts);
  const doc = useSignalValue(editor.doc);
  const docFile = useSignalValue((doc?.file ?? NO_FILE) as ReadonlySignal<FileNode | null>);
  // Editing a prefab: show it on its own, with no artboard behind it (a prefab is not part of any artboard).
  const isPrefab = docFile !== null && docFile.decls.some((d) => d.kind === "prefab" && d.name === owner);
  // An artboard without `bg` is transparent (a UI component for a web page): no background or shadow behind it either.
  const clear = isPrefab || (docFile !== null && docFile.decls.some((d) => d.kind === "artboard" && d.name === owner && d.bg === null));

  // Paint the overlay whenever anything it shows changed.
  useEffect(() => {
    const c = overlay.current;
    const ctx = c?.getContext("2d");
    if (c === null || c === undefined || ctx === null || ctx === undefined) return;
    paintOverlay(ctx, stage.overlayModel());
  }, [stage, tick, view, art, grid, colliders, selection, preset, tool, pixelCursor, pixelSelection, onion]);

  // Marching ants: frame-stepped, and still when the user prefers reduced motion.
  useEffect(() => {
    if (reduced || selection.length === 0) return;
    const id = window.setInterval(() => stage.stepAnts(), 140);
    return () => window.clearInterval(id);
  }, [stage, reduced, selection.length]);

  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = viewRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pointer = (e: PointerEvent): StagePointer => ({ ...local(e), button: e.button, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
  // A fast stroke arrives as several pointer samples per event; each one extends the stroke so no pixel between them is skipped.
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = viewRef.current!.getBoundingClientRect();
    for (const c of pointerSamples(e.nativeEvent as CoalescingEvent)) stage.pointerMove({ x: c.clientX - r.left, y: c.clientY - r.top, button: e.button, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    viewRef.current?.focus();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    stage.pointerDown(pointer(e));
    if (e.button === 1) e.preventDefault();
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // With a paint tool the stage keeps the keys: arrows move the pixel cursor and Space paints instead of playing.
    if (stage.paintKeyDown(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (stage.key(e)) e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (stage.paintKeyUp(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const label = `Stage: artboard ${owner ?? ""}, ${art.w} by ${art.h} pixels. ${
    tool === "select" ? "Arrow keys move the selection one pixel, Shift moves eight." : `${TOOL_LABELS[tool]} tool: arrow keys move the pixel cursor, Space paints, Shift moves eight.`
  }`;
  return (
    <div
      id="stage-panel"
      ref={viewRef}
      className="stage-view"
      role="group"
      aria-label={label}
      tabIndex={0}
      style={{ touchAction: "none", cursor: editor.space.active ? "grab" : tool === "select" ? "default" : "crosshair" }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={() => stage.pointerUp()}
      onPointerCancel={() => stage.pointerUp()}
      onPointerLeave={() => {
        if (!stage.dragging) editor.cursor.value = null;
      }}
      onKeyDown={onKey}
      onKeyUp={onKeyUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className={`stage-board${clear ? " prefab" : ""}`} style={{ left: board.left, top: board.top, width: board.width, height: board.height }} data-testid="stage-board">
        <div ref={surfaces} style={{ position: "absolute", inset: 0 }} />
        <canvas
          ref={overlay}
          className="stage-overlay"
          width={art.w * view.zoom}
          height={art.h * view.zoom}
          style={{ width: board.width, height: board.height, pointerEvents: "none" }}
          aria-hidden="true"
        />
      </div>
      <div className="ab-label">
        <span>{owner ?? "no artboard"}</span>
        <span className="tag">{isPrefab ? "prefab" : "active"}</span>
        <span className="dim">{art.w}x{art.h}</span>
      </div>
      {problem !== "" ? (
        <div role="alert" style={{ position: "absolute", left: 12, bottom: 12, background: "var(--bk)", border: "1px solid var(--line)", borderRadius: 6, boxShadow: "var(--shadow)", padding: "4px 8px", maxWidth: "60%" }}>
          Error: {problem}
        </div>
      ) : null}
    </div>
  );
}
