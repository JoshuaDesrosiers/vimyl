import { useLayoutEffect, useRef } from "react";
import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";
import { ContextPalette } from "./ContextPalette";
import { SourceEditor } from "./SourceEditor";

/** Gap between the dock and the stage edge, and between the dock and the artboard (CSS pixels). */
const MARGIN = 12;

/**
 * The floating column at the stage's left while a paint tool is active: the context palette and, when the selected node is
 * paintable, the source editor. The stage reserves the column's width (`StageModel.setReserve`), so the artboard is fitted
 * beside it and the panels never cover it. Hidden in Code mode and while the scene plays.
 */
export function PaintDock() {
  const editor = useEditor();
  const tool = useSignalValue(editor.tool);
  const mode = useSignalValue(editor.layout.mode);
  const play = useSignalValue(editor.play.state);
  const stage = useSignalValue(editor.stage);
  const asset = useSignalValue(editor.paint.asset);
  const ref = useRef<HTMLDivElement>(null);
  const open = tool !== "select" && mode !== "code" && play === "stopped";

  // Tell the stage how much room the column takes, now and whenever its size changes (the source editor comes and goes).
  useLayoutEffect(() => {
    if (stage === null) return;
    const el = ref.current;
    if (!open || el === null) {
      stage.model.setReserve(0);
      return;
    }
    const measure = () => stage.model.setReserve(el.offsetWidth + MARGIN * 2);
    measure();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      stage.model.setReserve(0);
    };
  }, [stage, open, asset]);

  if (!open) return null;
  return (
    <div ref={ref} className="paint-dock" role="group" aria-label="Paint panels">
      <ContextPalette />
      <SourceEditor />
    </div>
  );
}
