import { lazy, Suspense } from "react";
import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";

/** The animation editors (timeline, state machine graph) load the first time Animate mode opens: they are not on the path of the first frame. */
const AnimateDock = lazy(() => import("../animate/AnimateDock").then((m) => ({ default: m.AnimateDock })));

/**
 * The dock of Animate mode: the Timeline and State machine tabs and Play (`animate/AnimateDock`). Until its code has loaded it
 * is an empty dock of the right height, so the stage does not jump.
 */
export function Dock() {
  const editor = useEditor();
  const height = useSignalValue(editor.layout.dock);
  return (
    <Suspense
      fallback={
        <section className="dock" aria-label="Animation dock" aria-busy="true" style={{ height }}>
          <p className="dim" role="status" style={{ padding: 10 }}>
            Loading the animation tools
          </p>
        </section>
      }
    >
      <AnimateDock />
    </Suspense>
  );
}