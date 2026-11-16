import type { InputValue } from "@griddle/runtime";

/** Props for the <Griddle /> component. */
export interface GriddleProps {
  /** `.grd` source text or URL. */
  src: string;
  /** Component name inside the file (defaults to the first component). */
  component?: string;
  /** Data bound to the component's inputs. */
  inputs?: Record<string, InputValue>;
  /** Called when the state machine changes state. */
  onStateChange?: (state: string) => void;
}

/**
 * Renders a Griddle component. Placeholder until the runtime spec is implemented.
 */
export function Griddle(props: GriddleProps) {
  // TODO(react spec): mount runtime on a canvas, sync inputs, expose a11y layer.
  return <canvas data-griddle={props.component ?? ""} style={{ imageRendering: "pixelated" }} />;
}
