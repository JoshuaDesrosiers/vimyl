import "./draw.css";
import { useEffect, useRef } from "react";
import { useEditor } from "../app/context";
import { FloatingLayer } from "../theme/FloatingLayer";
import { useOutsideClose } from "../theme/MenuButton";
import { PixelIcon } from "../theme/PixelIcon";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { ContextPalette } from "./ContextPalette";
import { spriteNamed } from "./pixels";
import { ruleOf } from "./source-model";
import { SourceEditor } from "./SourceEditor";
import { TOOL_LABELS, type PaintTool } from "./tools";
import type { IconName } from "../theme/icons";

const QUICK_TOOLS: readonly [PaintTool, IconName][] = [
  ["pencil", "pencil"],
  ["eraser", "eraser"],
  ["fill", "bucket"],
  ["picker", "picker"],
];

/**
 * "Quick edit" (a context-menu action on sprites and sprite nodes): the small pixel editor in a popover next to the pointer, for a
 * touch-up without leaving the artboard. Same tools, undo and live atlas as a drawing tab; "Open in tab" moves to the full editor.
 * Escape or a click outside closes it.
 */
export function QuickEditPopover() {
  const editor = useEditor();
  const q = useSignalValue(editor.quickEdit);
  const tool = useSignalValue(editor.tool);
  const file = useComputedValue(() => editor.project.value.doc(q?.doc ?? "")?.file.value ?? null, [editor, q?.doc]);
  const layer = useRef<HTMLDivElement>(null);
  const close = () => {
    editor.quickEdit.value = null;
    if (editor.view.peek() !== "draw") editor.tool.value = "select";
    editor.stage.peek()?.refreshAsset();
  };
  useOutsideClose(layer, q !== null, close);
  const sprite = q === null || file === null ? null : spriteNamed(file, q.sprite);
  const rule = q === null || file === null ? null : ruleOf(file, q.sprite);

  useEffect(() => {
    void editor.stage.peek()?.loadPaint();
    if (editor.tool.peek() === "select") editor.setTool("pencil");
  }, [editor]);
  useEffect(() => {
    if (q === null || sprite === null) return;
    const choice = editor.paint.frameChoice.peek();
    const frame = choice !== null && choice.sprite === q.sprite && choice.frame < sprite.frames.length ? choice.frame : 0;
    editor.paint.asset.value = { node: "", kind: rule !== null ? "nineslice" : "sprite", sprite: q.sprite, frame, frameCount: sprite.frames.length, w: sprite.width, h: sprite.height, rule };
  }, [editor, q, sprite, rule]);

  if (q === null || sprite === null) return null;
  return (
    <FloatingLayer anchor={{ x: q.x, y: q.y }} layerRef={layer} id="quick-edit" zIndex={900}>
      {() => (
        <div
          className="quick-edit"
          role="dialog"
          aria-label={`Quick edit ${q.sprite}`}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        >
          <div className="qe-h">
            <span className="px">quick edit</span>
            <div role="group" aria-label="Tools" style={{ display: "flex", gap: 2 }}>
              {QUICK_TOOLS.map(([t, icon]) => (
                <button key={t} type="button" className="tool" aria-pressed={tool === t} aria-label={`${TOOL_LABELS[t]} tool`} title={TOOL_LABELS[t]} onClick={() => editor.setTool(t)}>
                  <PixelIcon name={icon} scale={1} />
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                const target = { kind: "sprite" as const, doc: q.doc, name: q.sprite };
                editor.quickEdit.value = null;
                editor.openTab(target);
              }}
            >
              Open in tab
            </button>
            <button type="button" className="btn sm" aria-label="Close quick edit" onClick={close}>
              x
            </button>
          </div>
          <ContextPalette />
          <SourceEditor maxCss={176} />
        </div>
      )}
    </FloatingLayer>
  );
}
