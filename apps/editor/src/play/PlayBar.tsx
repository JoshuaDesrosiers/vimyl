import { useEditor } from "../app/context";
import { Button } from "../theme/Button";
import { PixelIcon } from "../theme/PixelIcon";
import { useSignalValue } from "../theme/use-signal";

/**
 * Play and Stop, and "Keep changes" while playing. Floats over the stage at the bottom right (design/mockup.html). Space
 * toggles play and Esc stops, also from inside the play frame.
 */
export function PlayBar() {
  const editor = useEditor();
  const state = useSignalValue(editor.play.state);
  const changes = useSignalValue(editor.play.hasChanges);
  const live = useSignalValue(editor.live.values);
  const playing = state === "playing";
  return (
    <div className="float-bar">
      {playing ? <span className="keys">esc stops</span> : null}
      {playing ? (
        <Button title="Keep what you changed while playing (view model values and edits) when the scene stops" disabled={!changes && live.size === 0} onClick={() => editor.play.keepChanges()}>
          Keep changes
        </Button>
      ) : null}
      <Button variant="inv" disabled={state === "loading"} aria-keyshortcuts="Space" onClick={() => editor.run("togglePlay")}>
        {state === "stopped" ? "Play" : state === "loading" ? "Loading" : "Stop"}
      </Button>
    </div>
  );
}

/** The play tool of the toolbar: a pressed toggle that mirrors the state. */
export function PlayTool() {
  const editor = useEditor();
  const state = useSignalValue(editor.play.state);
  return (
    <button type="button" className="tool" aria-pressed={state === "playing"} title="Play (Space)" aria-label={state === "playing" ? "Stop playing" : "Play"} disabled={state === "loading"} onClick={() => editor.run("togglePlay")}>
      <PixelIcon name={state === "playing" ? "stop" : "play"} />
    </button>
  );
}
