import "./draw.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FileNode, SceneNode as SceneNodeAst, SpriteNode } from "@griddle/lang";
import { useEditor } from "../app/context";
import { tabDomId } from "../model/tabs";
import { announce } from "../theme/announce";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { ContextPalette } from "./ContextPalette";
import { addFrameOps, deleteFrameOps, duplicateFrameOps, editableFrames, moveFrameOps } from "./frame-ops";
import { gridOf, paletteFor, spriteNamed } from "./pixels";
import { ruleOf } from "./source-model";
import { SourceEditor } from "./SourceEditor";
import type { Op } from "../model/ops";

/** Whether a nine-slice node of any artboard or prefab draws the sprite. */
function usedAsNineSlice(file: FileNode, name: string): boolean {
  const visit = (nodes: readonly SceneNodeAst[]): boolean => nodes.some((n) => (n.nodeType === "nineslice" && n.props.sprite?.t === "ident" && n.props.sprite.v === name) || visit(n.children));
  return file.decls.some((d) => (d.kind === "artboard" ? visit(d.nodes) : d.kind === "prefab" ? visit(d.children) : false));
}

/** Size of a filmstrip thumbnail, CSS pixels. */
const THUMB = 40;

/** One frame drawn small, whole pixels per sprite pixel when it fits. */
function Thumb({ file, sprite, frame }: { file: FileNode; sprite: SpriteNode; frame: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    const grid = gridOf(sprite, frame);
    const pal = paletteFor(file, sprite);
    if (c === null || c === undefined || grid === null || pal === null) return;
    const k = Math.max(1, Math.floor(THUMB / Math.max(grid.w, grid.h)));
    const ox = (THUMB - grid.w * k) >> 1;
    const oy = (THUMB - grid.h * k) >> 1;
    c.clearRect(0, 0, THUMB, THUMB);
    const colors = new Map(pal.colors.map((x) => [x.char.charCodeAt(0), x.color]));
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        const col = colors.get(grid.data[y * grid.w + x]!);
        if (col === null || col === undefined) continue;
        c.fillStyle = col;
        c.fillRect(ox + x * k, oy + y * k, k, k);
      }
    }
  }, [file, sprite, frame]);
  return <canvas ref={ref} width={THUMB} height={THUMB} aria-hidden="true" style={{ width: THUMB, height: THUMB, imageRendering: "pixelated" }} />;
}

/**
 * A sprite open in its own tab: the pixel editor at the largest zoom the tab allows, the palette beside it, and every frame of the
 * sprite in a filmstrip below (add, duplicate, delete, move; each one undo step). Painting uses the same tools, undo and live
 * atlas as everywhere else, so every artboard that draws the sprite changes with it. The paint tools work only here (and in
 * Quick edit).
 */
export function DrawView() {
  const editor = useEditor();
  const tab = useSignalValue(editor.activeTab);
  const doc = useSignalValue(editor.doc);
  const file = useComputedValue(() => editor.doc.value?.file.value ?? null, [editor]);
  const choice = useSignalValue(editor.paint.frameChoice);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(256);
  const name = tab?.kind === "sprite" ? tab.name : "";
  const sprite = file === null ? null : spriteNamed(file, name);
  const frameCount = sprite?.frames.length ?? 0;
  const frame = choice !== null && choice.sprite === name && choice.frame < frameCount ? choice.frame : 0;

  // The painting code and a paint tool: a drawing tab is for drawing.
  useEffect(() => {
    void editor.stage.peek()?.loadPaint();
    if (editor.tool.peek() === "select") editor.setTool("pencil");
    return () => editor.stage.peek()?.refreshAsset();
  }, [editor]);

  // The asset the pixel editor, the palette and the paint controller work on is this sprite (not the selected node's).
  const rule = file === null || sprite === null ? null : ruleOf(file, name);
  // A sprite that a nine-slice node draws gets the slice guides (or the offer to add them) even before it has a rule.
  const slice = rule !== null || (file !== null && usedAsNineSlice(file, name));
  useEffect(() => {
    if (sprite === null) return;
    editor.paint.asset.value = { node: "", kind: slice ? "nineslice" : "sprite", sprite: name, frame, frameCount, w: sprite.width, h: sprite.height, rule };
  }, [editor, name, sprite?.width, sprite?.height, frame, frameCount, rule, slice]);

  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    // Without a layout (no size yet) the editor uses its usual 192 px.
    const measure = () => setRoom(el.clientWidth === 0 || el.clientHeight === 0 ? 192 : Math.max(96, Math.min(el.clientWidth - 32, el.clientHeight - 64)));
    measure();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  if (tab === null || tab.kind !== "sprite") return null;
  const panel = { id: "draw-panel", role: "tabpanel", "aria-labelledby": tabDomId(tab.id) } as const;
  if (file === null || sprite === null) {
    return (
      <div className="draw-view" {...panel}>
        <p className="dim" style={{ padding: 16 }}>
          Sprite {name} is not in {tab.doc}.
        </p>
      </div>
    );
  }
  const editable = editableFrames(file, name);
  const run = (label: string, ops: Op[] | null, next: number) => {
    if (ops === null || doc === null || !doc.run(label, ops)) return;
    editor.paint.frameChoice.value = { sprite: name, frame: next };
    announce(`${label}: frame ${next + 1} of ${spriteNamed(doc.file.peek(), name)?.frames.length ?? 0}`);
  };
  const choose = (i: number) => {
    editor.paint.frameChoice.value = { sprite: name, frame: i };
    announce(`Frame ${i + 1} of ${frameCount}`);
  };
  return (
    <div className="draw-view" {...panel}>
      <div className="draw-side">
        <ContextPalette />
      </div>
      <div className="draw-main" ref={box}>
        <SourceEditor maxCss={room} frames={false} title={`${name}  frame ${frame + 1}/${frameCount}`} />
      </div>
      <div className="filmstrip" role="group" aria-label={`Frames of ${name}`}>
        <div className="film-frames">
          {sprite.frames.map((_, i) => (
            <button
              key={i}
              type="button"
              className="film-frame"
              aria-pressed={i === frame}
              aria-label={`Frame ${i + 1}`}
              title={`Frame ${i + 1}`}
              onClick={() => choose(i)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  const to = (i + (e.key === "ArrowRight" ? 1 : -1) + frameCount) % frameCount;
                  if (e.altKey) run("Move frame", moveFrameOps(file, name, i, to), to);
                  else choose(to);
                  (e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus();
                } else if (e.key === "Delete") {
                  e.preventDefault();
                  run("Delete frame", deleteFrameOps(file, name, i), Math.max(0, i - 1));
                }
              }}
            >
              <Thumb file={file} sprite={sprite} frame={i} />
              <span className="film-n">{i + 1}</span>
            </button>
          ))}
        </div>
        <div className="film-actions">
          <button type="button" className="btn sm" disabled={!editable} title="Add a blank frame after this one" onClick={() => run("Add frame", addFrameOps(file, name, frame + 1), frame + 1)}>
            + Frame
          </button>
          <button type="button" className="btn sm" disabled={!editable} title="Duplicate this frame" onClick={() => run("Duplicate frame", duplicateFrameOps(file, name, frame), frame + 1)}>
            Duplicate
          </button>
          <button type="button" className="btn sm" disabled={!editable || frame === 0} title="Move this frame left (Alt+Left)" aria-label="Move frame left" onClick={() => run("Move frame", moveFrameOps(file, name, frame, frame - 1), frame - 1)}>
            {"<"}
          </button>
          <button type="button" className="btn sm" disabled={!editable || frame >= frameCount - 1} title="Move this frame right (Alt+Right)" aria-label="Move frame right" onClick={() => run("Move frame", moveFrameOps(file, name, frame, frame + 1), frame + 1)}>
            {">"}
          </button>
          <button type="button" className="btn sm" disabled={!editable || frameCount < 2} title="Delete this frame (Delete)" onClick={() => run("Delete frame", deleteFrameOps(file, name, frame), Math.max(0, frame - 1))}>
            Delete
          </button>
          {!editable ? <span className="dim">frames of an imported image are edited in the image</span> : null}
        </div>
      </div>
    </div>
  );
}
