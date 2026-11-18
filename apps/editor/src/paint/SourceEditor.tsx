import { useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { NineSliceRule } from "@griddle/render";
import { useEditor } from "../app/context";
import type { Editor } from "../app/editor";
import { pointerSamples, type CoalescingEvent } from "../stage/pointer-samples";
import { announce } from "../theme/announce";
import { Button } from "../theme/Button";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { PaintKeys } from "./keys";
import { identityMapper, type PaintController } from "./paint-controller";
import { gridOf, paletteFor, spriteNamed } from "./pixels";
import {
  SIDES,
  SIDE_LABELS,
  arrowDelta,
  defaultRule,
  frameChips,
  guideLine,
  marginAtLine,
  maxMargin,
  nearestLine,
  paintSource,
  rawCellAt,
  ruleOf,
  sliceOp,
  sourceLayout,
  withMargin,
  type Side,
  type SourceLayout,
} from "./source-model";

/** The device pixel ratio, read when drawing (it changes with browser zoom). */
function dprNow(): number {
  return typeof window !== "undefined" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
}

/** One nine-slice guide: a slider that is also a drag handle. Arrow keys move it one pixel (Shift: four), Home and End go to the ends. */
function Guide({ side, rule, w, h, layout, dpr, onSet, onBegin, onEnd }: { side: Side; rule: NineSliceRule; w: number; h: number; layout: SourceLayout; dpr: number; onSet(value: number): void; onBegin(): void; onEnd(): void }) {
  const horizontal = side === "top" || side === "bottom";
  const line = (guideLine(rule, side, w, h) * layout.cell) / dpr;
  const max = maxMargin(rule, side, w, h);
  const margin = rule[side];
  const style = horizontal
    ? { left: 0, top: line - 4, width: layout.cssW, height: 9, cursor: "row-resize" }
    : { left: line - 4, top: 0, width: 9, height: layout.cssH, cursor: "col-resize" };
  const stroke = horizontal ? { top: 4, left: 0, right: 0, borderTop: "1px dashed #fff", boxShadow: "0 1px 0 #000" } : { left: 4, top: 0, bottom: 0, borderLeft: "1px dashed #fff", boxShadow: "1px 0 0 #000" };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const parent = e.currentTarget.parentElement!.getBoundingClientRect();
    onSet(marginAtLine(side, nearestLine(layout, dpr, side, e.clientX - parent.left, e.clientY - parent.top), w, h));
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={SIDE_LABELS[side]}
      aria-orientation={horizontal ? "vertical" : "horizontal"}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={margin}
      aria-valuetext={`${margin} ${margin === 1 ? "pixel" : "pixels"}`}
      data-side={side}
      style={{ position: "absolute", touchAction: "none", ...style }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        e.currentTarget.focus();
        e.stopPropagation();
        onBegin();
      }}
      onPointerMove={(e) => {
        if (e.buttons !== 0) move(e);
      }}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 4 : 1;
        let to: number | null = null;
        if (e.key === "Home") to = 0;
        else if (e.key === "End") to = max;
        else {
          const d = arrowDelta(side, e.key);
          if (d !== 0) to = margin + d * step;
        }
        if (to === null) return;
        e.preventDefault();
        e.stopPropagation();
        onSet(to);
      }}
    >
      <span aria-hidden="true" style={{ position: "absolute", pointerEvents: "none", ...stroke }} />
    </div>
  );
}

/** The part of the editor a tool or key needs from the controller of the stage. */
function controllerOf(editor: Editor): PaintController | null {
  return editor.stage.peek()?.paint ?? null;
}

/**
 * The floating source editor: the sprite the selected node shows, at a large zoom, with a grid, nine-slice guides and frame chips.
 * Painting here is the same as on the stage (same tools, same undo), without the mapping: cells are sprite pixels.
 *
 * Shown while a paint tool is active and the selected node is paintable. The canvas is keyboard-operable like the stage: arrow
 * keys move a pixel cursor, Space paints, Enter confirms a selection. Each nine-slice margin is a slider.
 */
export function SourceEditor({ maxCss = 192, frames = true, title }: { maxCss?: number; frames?: boolean; title?: string } = {}) {
  const editor = useEditor();
  const asset = useSignalValue(editor.paint.asset);
  const choice = useSignalValue(editor.paint.frameChoice);
  const selection = useSignalValue(editor.paint.selection);
  const cursor = useSignalValue(editor.paint.sourceCursor);
  const live = useSignalValue(editor.paint.live);
  const file = useComputedValue(() => editor.doc.value?.file.value ?? null, [editor]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hold = useRef({ sprite: "", frame: 0, w: 1, h: 1 });

  const frame = asset === null ? 0 : asset.kind !== "progress" && choice !== null && choice.sprite === asset.sprite && choice.frame < asset.frameCount ? choice.frame : asset.frame;
  hold.current = { sprite: asset?.sprite ?? "", frame, w: asset?.w ?? 1, h: asset?.h ?? 1 };
  const dpr = dprNow();
  const layout = useMemo(() => (asset === null ? null : sourceLayout(asset.w, asset.h, dpr, maxCss)), [asset, dpr, maxCss]);

  // The keyboard painter is made when a key first arrives: the controller exists then (the painting code loads when a paint tool is chosen).
  const keysRef = useRef<{ ctl: PaintController; keys: PaintKeys } | null>(null);
  const keysFor = (): PaintKeys | null => {
    const ctl = controllerOf(editor);
    if (ctl === null) return null;
    if (keysRef.current === null || keysRef.current.ctl !== ctl) {
      keysRef.current = {
        ctl,
        keys: new PaintKeys(ctl, {
          cursor: editor.paint.sourceCursor,
          size: () => ({ w: hold.current.w, h: hold.current.h }),
          start: () => ({ x: 0, y: 0 }),
          source: () => ({ sprite: hold.current.sprite, frame: hold.current.frame, map: identityMapper(hold.current.w, hold.current.h), node: null }),
          enabled: () => editor.play.state.peek() === "stopped",
        }),
      };
    }
    return keysRef.current.keys;
  };
  // Draw: the pixels of the frame (the live ones while a stroke runs), the selection and the cursor.
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (el === null || el === undefined || ctx === null || ctx === undefined || asset === null || layout === null || file === null) return;
    const sprite = spriteNamed(file, asset.sprite);
    if (sprite === null) return;
    const grid = controllerOf(editor)?.liveGrid(asset.sprite, frame) ?? gridOf(sprite, frame);
    if (grid === null) return;
    paintSource(ctx, {
      grid,
      palette: paletteFor(file, sprite),
      layout,
      selection: selection !== null && selection.sprite === asset.sprite && selection.frame === frame ? selection.rect : null,
      cursor,
      phase: 0,
    });
  }, [editor, asset, layout, file, frame, selection, cursor, live]);

  if (asset === null || layout === null) return null;
  const doc = editor.doc.peek();
  const sprite = file === null ? null : spriteNamed(file, asset.sprite);
  const chips = frameChips(asset.kind === "progress" ? 1 : asset.frameCount);
  // The margins come from the document, so a dragged guide follows the pointer at once (the stage catches up when it rebuilds).
  const rule = asset.kind === "nineslice" && file !== null ? ruleOf(file, asset.sprite) : null;

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return rawCellAt(layout, dprNow(), e.clientX - r.left, e.clientY - r.top);
  };
  const source = { sprite: asset.sprite, frame, map: identityMapper(asset.w, asset.h), node: null };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctl = controllerOf(editor);
    if (ctl === null || editor.play.state.peek() !== "stopped") return;
    canvas.current?.focus();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    ctl.begin(source, local(e), { button: e.button, shift: e.shiftKey, alt: e.altKey });
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctl = controllerOf(editor);
    const here = local(e);
    if (here.x >= 0 && here.y >= 0 && here.x < asset.w && here.y < asset.h) {
      const c = editor.paint.sourceCursor.peek();
      if (c === null || c.x !== here.x || c.y !== here.y) editor.paint.sourceCursor.value = here;
    }
    if (ctl === null || !ctl.running) return;
    ctl.move(pointerSamples(e.nativeEvent as CoalescingEvent).map((s) => local(s)));
  };
  const up = () => controllerOf(editor)?.end();

  const setMargin = (side: Side, value: number) => {
    if (doc === null || rule === null) return;
    const next = withMargin(rule, side, value, asset.w, asset.h);
    if (next === rule) return;
    const op = file === null ? null : sliceOp(file, asset.sprite, next);
    if (op === null) return;
    doc.run("Move slice guide", [op], { coalesce: `slice:${asset.sprite}` });
  };
  // A drag is one command however long it takes; arrow keys merge when they come quickly, like the inspector's fields.
  const beginGuide = () => doc?.history.beginGesture(`slice:${asset.sprite}`);
  const endGuide = () => doc?.history.endGesture();
  const addGuides = () => {
    const op = file === null ? null : sliceOp(file, asset.sprite, defaultRule(asset.w, asset.h));
    if (doc !== null && op !== null && doc.run("Add nine-slice rule", [op])) announce(`Added nine-slice guides to ${asset.sprite}`);
  };

  const label = `Source of ${asset.sprite}, frame ${frame + 1} of ${asset.frameCount}, ${asset.w} by ${asset.h} pixels. Arrow keys move the pixel cursor, Space paints.`;
  return (
    <section className="asset-ed" aria-label={`${asset.sprite} source`}>
      <div className="ae-h">
        <span className="px">{title ?? `${asset.sprite} source`}</span>
        <span className="dim">
          {asset.w}x{asset.h}
          {rule !== null ? ` 9s ${rule.top}/${rule.right}/${rule.bottom}/${rule.left} ${rule.tile ? "tile" : "stretch"}` : ""}
        </span>
      </div>
      <div style={{ position: "relative", width: layout.cssW, height: layout.cssH }} data-testid="source-box">
        <canvas
          ref={canvas}
          width={layout.width}
          height={layout.height}
          role="application"
          aria-label={label}
          tabIndex={0}
          style={{ width: layout.cssW, height: layout.cssH, cursor: "crosshair", touchAction: "none" }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e: KeyboardEvent<HTMLCanvasElement>) => {
            if (keysFor()?.keyDown(e) === true) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onKeyUp={(e: KeyboardEvent<HTMLCanvasElement>) => {
            if (keysFor()?.keyUp(e) === true) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        />
        {rule !== null && SIDES.map((s) => <Guide key={s} side={s} rule={rule} w={asset.w} h={asset.h} layout={layout} dpr={dpr} onSet={(v) => setMargin(s, v)} onBegin={beginGuide} onEnd={endGuide} />)}
      </div>
      {asset.kind === "nineslice" && rule === null && sprite !== null ? (
        <Button small onClick={addGuides} title="Give this sprite nine-slice margins">
          Add slice guides
        </Button>
      ) : null}
      {frames && chips.length > 0 ? (
        <div className="ae-f" role="group" aria-label="Frames">
          {chips.map((c, i) => (
            <button
              key={c}
              type="button"
              className="btn sm"
              aria-pressed={i === frame}
              aria-label={`Frame ${i + 1}`}
              onClick={() => {
                editor.paint.frameChoice.value = { sprite: asset.sprite, frame: i };
                announce(`Frame ${i + 1} of ${asset.frameCount}`);
              }}
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}
      <span className="dim">edits apply everywhere this asset is used</span>
    </section>
  );
}
