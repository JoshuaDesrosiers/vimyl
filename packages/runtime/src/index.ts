/**
 * @griddle/runtime — renders Griddle components to a canvas and runs their state machines.
 *
 * Planned spec: `.kiro/specs/runtime/` (create in Kiro next).
 * Rendering rules: `.kiro/steering/pixel-rendering.md`.
 */

/** Values that can be bound to component inputs. */
export type InputValue = number | boolean | string;

/** A live component mounted on a canvas. */
export interface GriddleInstance {
  /** Set one or more inputs; the state machine reacts on the next tick. */
  setInputs(inputs: Record<string, InputValue>): void;
  /** Fire a trigger input. */
  fire(trigger: string): void;
  /** Current state machine state name. */
  readonly state: string;
  /** Stop the render loop and release resources. */
  destroy(): void;
}

// TODO(runtime spec): mount(canvas, source, component, options): GriddleInstance
