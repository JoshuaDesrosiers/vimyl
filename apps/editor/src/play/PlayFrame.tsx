import { useEffect, useRef } from "react";
import { useEditor } from "../app/context";
import type { StageController } from "../stage/stage-controller";
import { useSignalValue } from "../theme/use-signal";
import { IframeTransport } from "./iframe-transport";

function FrameBox({ stage, id }: { stage: StageController; id: number }) {
  const editor = useEditor();
  const board = useSignalValue(stage.model.board);
  const ref = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const t = new IframeTransport(el);
    let cancelled = false;
    void t.ready.then(() => {
      if (!cancelled) editor.play.provideTransport(t);
    });
    return () => {
      cancelled = true;
      t.dispose();
    };
  }, [id, editor]);

  return (
    <iframe
      ref={ref}
      title="Play frame: the running scene"
      src={`${import.meta.env.BASE_URL}play.html`}
      sandbox="allow-scripts"
      allow="gamepad"
      data-testid="play-frame"
      style={{ position: "absolute", left: board.left, top: board.top, width: board.width, height: board.height, border: 0, background: "transparent", boxShadow: "var(--shadow)" }}
    />
  );
}

/**
 * The play frame: `<iframe sandbox="allow-scripts">` laid over the board while the scene plays. The sandbox has no
 * `allow-same-origin`, so the frame has an opaque origin and no access to the editor's DOM, storage or cookies; it talks to
 * the editor only through `postMessage`. Scripts run here and nowhere else.
 */
export function PlayFrame() {
  const editor = useEditor();
  const frame = useSignalValue(editor.play.frame);
  const stage = useSignalValue(editor.stage);
  if (frame === null || stage === null) return null;
  return <FrameBox key={frame.id} stage={stage} id={frame.id} />;
}
