/**
 * Input: keyboard, gamepad and pointer mapped to named actions and two axes.
 *
 * Scripts only see actions (`input.pressed("jump")`) and axes (`input.axis("x")`), so a
 * game is remappable and every device works without script changes. `InputState` is pure
 * state fed by `keyDown`, `setPad` and `pointerButton`; `attach` wires it to DOM events,
 * feature-detected and optional. The scene calls `sample()` once per frame, which is when
 * `pressed` and `released` edges are computed.
 */

/** Physical inputs that trigger one action. Keys are `KeyboardEvent.code` values. */
export interface ActionBinding {
  keys?: readonly string[];
  /** Gamepad button indexes (standard mapping). */
  buttons?: readonly number[];
  /** Pointer button indexes. */
  pointer?: readonly number[];
}

/** Physical inputs of one axis. */
export interface AxisBinding {
  neg: readonly string[];
  pos: readonly string[];
  /** Gamepad stick axis index. */
  stick: number;
  /** D-pad button indexes: negative, positive direction. */
  dpad: readonly [number, number];
}

/** Default actions. */
export const DEFAULT_ACTIONS: Readonly<Record<string, ActionBinding>> = {
  jump: { keys: ["Space", "ArrowUp", "KeyW"], buttons: [0] },
  action: { keys: ["KeyZ", "KeyJ", "Enter"], buttons: [2], pointer: [0] },
  pause: { keys: ["Escape", "KeyP"], buttons: [9] },
  primary: { pointer: [0] },
};

/** Default axes: arrows and WASD, left stick, D-pad. */
export const DEFAULT_AXES: Readonly<Record<"x" | "y", AxisBinding>> = {
  x: { neg: ["ArrowLeft", "KeyA"], pos: ["ArrowRight", "KeyD"], stick: 0, dpad: [14, 15] },
  y: { neg: ["ArrowUp", "KeyW"], pos: ["ArrowDown", "KeyS"], stick: 1, dpad: [12, 13] },
};

/** Minimal gamepad shape (`Gamepad` satisfies it). */
export interface GamepadLike {
  readonly axes: ArrayLike<number>;
  readonly buttons: ArrayLike<boolean | { readonly pressed: boolean }>;
}

/** Minimal event shape the DOM adapter reads. DOM events satisfy it. */
export interface InputEventLike {
  readonly type: string;
  readonly code?: string;
  readonly key?: string;
  readonly button?: number;
  readonly clientX?: number;
  readonly clientY?: number;
}

/** Minimal event target the DOM adapter needs. `window`, `document` and elements satisfy it. */
export interface EventTargetLike {
  addEventListener(type: string, listener: (event: InputEventLike) => void): void;
  removeEventListener(type: string, listener: (event: InputEventLike) => void): void;
}

interface ActionState {
  binding: ActionBinding;
  held: boolean;
  pressed: boolean;
  released: boolean;
}

const DEADZONE = 0.2;

/**
 * The state of all input devices for one scene.
 *
 * @example
 * const state = new InputState();
 * state.keyDown("Space");
 * state.sample();
 * state.pressed("jump"); // true for this frame only
 */
export class InputState {
  private readonly keys = new Set<string>();
  private readonly padAxes = new Float32Array(8);
  private readonly padButtons = new Uint8Array(32);
  private readonly pointerButtons = new Uint8Array(8);
  private readonly actions = new Map<string, ActionState>();
  private readonly list: ActionState[] = [];
  private readonly axes: Record<"x" | "y", AxisBinding>;
  private readonly axisValue = { x: 0, y: 0 };
  /** Pointer position in the coordinates `attach` delivered (client px unless a mapper is set). */
  readonly pointer = { x: 0, y: 0, down: false };
  private padPoll: (() => ArrayLike<GamepadLike | null>) | null = null;
  private padsConnected = 0;

  constructor(
    actions: Readonly<Record<string, ActionBinding>> = DEFAULT_ACTIONS,
    axes: Readonly<Record<"x" | "y", AxisBinding>> = DEFAULT_AXES,
  ) {
    for (const name of Object.keys(actions)) this.bind(name, actions[name]!);
    this.axes = { x: axes.x, y: axes.y };
  }

  /**
   * Defines or replaces an action. This is how games offer remappable controls.
   *
   * @example
   * state.bind("jump", { keys: ["KeyX"], buttons: [1] });
   */
  bind(action: string, binding: ActionBinding): void {
    const existing = this.actions.get(action);
    if (existing !== undefined) existing.binding = binding;
    else {
      const state: ActionState = { binding, held: false, pressed: false, released: false };
      this.actions.set(action, state);
      this.list.push(state);
    }
  }

  /** Replaces the binding of one axis. */
  bindAxis(axis: "x" | "y", binding: AxisBinding): void {
    this.axes[axis] = binding;
  }

  /** Names of all actions. */
  actionNames(): string[] {
    return [...this.actions.keys()];
  }

  keyDown(code: string): void {
    this.keys.add(code);
  }
  keyUp(code: string): void {
    this.keys.delete(code);
  }

  /**
   * Sets the gamepad state. Call every frame while a pad is connected (`attach` does).
   *
   * @example
   * state.setPad([0.8, 0], [true, false]);
   */
  setPad(axes: ArrayLike<number>, buttons: ArrayLike<boolean | { readonly pressed: boolean }>): void {
    for (let i = 0; i < this.padAxes.length; i++) this.padAxes[i] = i < axes.length ? axes[i]! : 0;
    for (let i = 0; i < this.padButtons.length; i++) {
      const b = i < buttons.length ? buttons[i] : false;
      this.padButtons[i] = b === true || (typeof b === "object" && b !== null && b.pressed) ? 1 : 0;
    }
  }

  pointerButton(button: number, down: boolean): void {
    if (button >= 0 && button < this.pointerButtons.length) this.pointerButtons[button] = down ? 1 : 0;
    this.pointer.down = this.pointerButtons[0] === 1;
  }
  pointerMove(x: number, y: number): void {
    this.pointer.x = x;
    this.pointer.y = y;
  }

  /** Releases everything, for window blur and pause. */
  releaseAll(): void {
    this.keys.clear();
    this.padAxes.fill(0);
    this.padButtons.fill(0);
    this.pointerButtons.fill(0);
    this.pointer.down = false;
  }

  /** Computes this frame's `held`, `pressed` and `released` and axis values. Call once per frame. */
  sample(): void {
    if (this.padPoll !== null && this.padsConnected > 0) {
      const pads = this.padPoll();
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (p) {
          this.setPad(p.axes, p.buttons);
          break;
        }
      }
    }
    for (let n = 0; n < this.list.length; n++) {
      const a = this.list[n]!;
      const b = a.binding;
      let on = false;
      if (b.keys !== undefined) for (let i = 0; i < b.keys.length && !on; i++) on = this.keys.has(b.keys[i]!);
      if (b.buttons !== undefined) for (let i = 0; i < b.buttons.length && !on; i++) on = this.padButtons[b.buttons[i]!] === 1;
      if (b.pointer !== undefined) for (let i = 0; i < b.pointer.length && !on; i++) on = this.pointerButtons[b.pointer[i]!] === 1;
      a.pressed = on && !a.held;
      a.released = !on && a.held;
      a.held = on;
    }
    this.axisValue.x = this.computeAxis(this.axes.x);
    this.axisValue.y = this.computeAxis(this.axes.y);
  }

  private computeAxis(b: AxisBinding): number {
    let digital = 0;
    for (let i = 0; i < b.neg.length; i++) if (this.keys.has(b.neg[i]!)) digital -= 1;
    for (let i = 0; i < b.pos.length; i++) if (this.keys.has(b.pos[i]!)) digital += 1;
    if (this.padButtons[b.dpad[0]] === 1) digital -= 1;
    if (this.padButtons[b.dpad[1]] === 1) digital += 1;
    digital = digital < -1 ? -1 : digital > 1 ? 1 : digital;
    let analog = this.padAxes[b.stick] ?? 0;
    if (Math.abs(analog) < DEADZONE) analog = 0;
    return Math.abs(analog) > Math.abs(digital) ? analog : digital;
  }

  /** Horizontal or vertical axis from -1 to 1. */
  axis(name: "x" | "y"): number {
    return this.axisValue[name];
  }
  /** True during the frame the action went down. */
  pressed(action: string): boolean {
    return this.actions.get(action)?.pressed ?? false;
  }
  /** True while the action is down. */
  held(action: string): boolean {
    return this.actions.get(action)?.held ?? false;
  }
  /** True during the frame the action went up. */
  released(action: string): boolean {
    return this.actions.get(action)?.released ?? false;
  }

  /**
   * Connects keyboard, pointer and gamepad events from a DOM target. Returns a function that disconnects.
   * Gamepads are polled only after the browser reports one, and only where `navigator.getGamepads` exists.
   *
   * @example
   * const detach = scene.input.attach(window);
   */
  attach(
    target: EventTargetLike,
    options: { mapPointer?: (clientX: number, clientY: number, out: { x: number; y: number }) => void } = {},
  ): () => void {
    const nav = (globalThis as { navigator?: { getGamepads?: () => ArrayLike<GamepadLike | null> } }).navigator;
    if (nav?.getGamepads !== undefined) this.padPoll = () => nav.getGamepads!();
    const onKey = (down: boolean) => (e: InputEventLike) => {
      const code = e.code !== undefined && e.code !== "" ? e.code : e.key;
      if (code === undefined) return;
      if (down) this.keyDown(code);
      else this.keyUp(code);
    };
    const kd = onKey(true);
    const ku = onKey(false);
    const pd = (e: InputEventLike) => this.pointerButton(e.button ?? 0, true);
    const pu = (e: InputEventLike) => this.pointerButton(e.button ?? 0, false);
    const pm = (e: InputEventLike) => {
      if (e.clientX === undefined || e.clientY === undefined) return;
      if (options.mapPointer !== undefined) options.mapPointer(e.clientX, e.clientY, this.pointer);
      else this.pointerMove(e.clientX, e.clientY);
    };
    const blur = () => this.releaseAll();
    const connect = () => void this.padsConnected++;
    const disconnect = () => void (this.padsConnected = Math.max(0, this.padsConnected - 1));
    const handlers: [string, (e: InputEventLike) => void][] = [
      ["keydown", kd],
      ["keyup", ku],
      ["pointerdown", pd],
      ["pointerup", pu],
      ["pointercancel", pu],
      ["pointermove", pm],
      ["blur", blur],
      ["gamepadconnected", connect],
      ["gamepaddisconnected", disconnect],
    ];
    for (const [type, fn] of handlers) target.addEventListener(type, fn);
    return () => {
      for (const [type, fn] of handlers) target.removeEventListener(type, fn);
    };
  }
}

let active = new InputState();

/**
 * Selects the state the global `input` reads. The scene does this at the start of each frame,
 * so scripts of several scenes on one page each see their own input.
 *
 * @example
 * setActiveInput(scene.input);
 */
export function setActiveInput(state: InputState): void {
  active = state;
}

/**
 * Input as scripts use it.
 *
 * @example
 * body.velocity.x = input.axis("x") * this.speed;
 * if (input.pressed("jump")) jump();
 */
export const input = {
  /** Horizontal or vertical axis from -1 to 1. */
  axis(name: "x" | "y"): number {
    return active.axis(name);
  },
  /** True during the frame the action went down. */
  pressed(action: string): boolean {
    return active.pressed(action);
  },
  /** True while the action is down. */
  held(action: string): boolean {
    return active.held(action);
  },
  /** True during the frame the action went up. */
  released(action: string): boolean {
    return active.released(action);
  },
  /** Pointer position and primary button state. */
  get pointer(): Readonly<{ x: number; y: number; down: boolean }> {
    return active.pointer;
  },
};
