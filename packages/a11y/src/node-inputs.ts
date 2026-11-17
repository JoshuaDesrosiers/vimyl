/**
 * Per-node interaction state: `hovered`, `pressed` and `focused`.
 *
 * A pointer and an assistive technology must look the same to the game, so both write here through the same methods.
 * A pointer calls `enter`, `down`, `up`, `leave`. Activating a control with the keyboard, a screen reader or a switch
 * has no pointer to hold the button down, so `activate` sets the same three flags and keeps `pressed` for one whole
 * frame (a state machine that samples once a frame must see it), then lets go. Whatever reads these flags (a script, the
 * runtime mapping them onto view-model properties) cannot tell the two apart.
 *
 * State lives in a `Uint8Array` indexed by the node's slot, so reading it in a hot loop costs nothing.
 */

/** Bits of a node's interaction flags. */
export const INPUT = { hovered: 1, pressed: 2, focused: 4 } as const;

/** Called when a flag changes: the node's slot, the bit of {@link INPUT} and its new value. */
export type InputListener = (slot: number, bit: number, on: boolean) => void;

/**
 * Interaction state of the nodes of one scene.
 *
 * @example
 * const inputs = new NodeInputs();
 * inputs.activate(node.slot, scene.time.frame);
 * inputs.pressed(node.slot); // true until the next frame ends
 */
export class NodeInputs {
  /** The flags of every node, by slot. */
  flags = new Uint8Array(64);
  /** Slot that has keyboard focus, or -1. */
  focusSlot = -1;
  /**
   * Whether focus should be drawn: true when focus arrived by keyboard or assistive technology, false when a pointer put it
   * there (the same rule as CSS `:focus-visible`).
   */
  focusVisible = false;
  /** Increases on every change. */
  version = 0;

  readonly #listeners: InputListener[] = [];
  /** Slots whose `pressed` is held for a frame, and the frame they started in. */
  #pulseSlot = new Int32Array(8);
  #pulseFrame = new Int32Array(8);
  /** 1 when the pointer was already over the node at the time, so releasing the activation keeps it hovered. */
  #pulseHover = new Uint8Array(8);
  #pulses = 0;

  /** True while the pointer is over the node (or an activation is under way). */
  hovered(slot: number): boolean {
    return slot < this.flags.length && (this.flags[slot]! & INPUT.hovered) !== 0;
  }

  /** True while the node is held down. */
  pressed(slot: number): boolean {
    return slot < this.flags.length && (this.flags[slot]! & INPUT.pressed) !== 0;
  }

  /** True while the node has focus. */
  focused(slot: number): boolean {
    return slot < this.flags.length && (this.flags[slot]! & INPUT.focused) !== 0;
  }

  /**
   * Calls `fn` for every change. Returns the function that stops it.
   *
   * @example
   * const stop = inputs.subscribe((slot, bit, on) => log(slot, bit, on));
   */
  subscribe(fn: InputListener): () => void {
    this.#listeners.push(fn);
    return () => {
      const i = this.#listeners.indexOf(fn);
      if (i >= 0) this.#listeners.splice(i, 1);
    };
  }

  /** The pointer moved onto the node. */
  enter(slot: number): void {
    this.#set(slot, INPUT.hovered, true);
  }

  /** The pointer left the node. */
  leave(slot: number): void {
    this.#set(slot, INPUT.hovered, false);
  }

  /** The pointer went down on the node: pressed, and focused (by pointer, so no focus ring). */
  down(slot: number): void {
    this.focus(slot, false);
    this.#set(slot, INPUT.pressed, true);
  }

  /** The pointer went up (or was cancelled). */
  up(slot: number): void {
    this.#set(slot, INPUT.pressed, false);
  }

  /**
   * Gives focus to a node. `visible` says whether the focus ring shows (keyboard and assistive technology: yes).
   *
   * @example
   * inputs.focus(node.slot, true);
   */
  focus(slot: number, visible: boolean): void {
    if (this.focusSlot >= 0 && this.focusSlot !== slot) this.#set(this.focusSlot, INPUT.focused, false);
    this.focusSlot = slot;
    if (this.focusVisible !== visible) {
      this.focusVisible = visible;
      this.version++;
    }
    this.#set(slot, INPUT.focused, true);
  }

  /** Focus left the node. */
  blur(slot: number): void {
    this.#set(slot, INPUT.focused, false);
    if (this.focusSlot === slot) {
      this.focusSlot = -1;
      this.focusVisible = false;
    }
  }

  /**
   * Activates a node the way a click does, without a pointer: hovered, focused and pressed now; `pressed` and `hovered` are
   * released by the first {@link endFrame} of a later frame, so every frame that follows sees the press.
   *
   * @example
   * inputs.activate(node.slot, scene.time.frame);
   */
  activate(slot: number, frame: number): void {
    this.focus(slot, this.focusSlot === slot ? this.focusVisible : true);
    const wasHovered = this.hovered(slot);
    this.#set(slot, INPUT.hovered, true);
    this.#set(slot, INPUT.pressed, true);
    if (this.#pulses === this.#pulseSlot.length) {
      const s = new Int32Array(this.#pulses * 2);
      s.set(this.#pulseSlot);
      const f = new Int32Array(this.#pulses * 2);
      f.set(this.#pulseFrame);
      const h = new Uint8Array(this.#pulses * 2);
      h.set(this.#pulseHover);
      this.#pulseSlot = s;
      this.#pulseFrame = f;
      this.#pulseHover = h;
    }
    this.#pulseSlot[this.#pulses] = slot;
    this.#pulseFrame[this.#pulses] = frame;
    this.#pulseHover[this.#pulses] = wasHovered ? 1 : 0;
    this.#pulses++;
  }

  /**
   * Ends the frame `frame`: releases the activations that started in an earlier frame. Call it once per frame, after the
   * scene advanced. Does nothing (and allocates nothing) when no activation is pending.
   */
  endFrame(frame: number): void {
    let kept = 0;
    for (let i = 0; i < this.#pulses; i++) {
      const slot = this.#pulseSlot[i]!;
      if (this.#pulseFrame[i]! < frame) {
        this.#set(slot, INPUT.pressed, false);
        if (this.#pulseHover[i] === 0) this.#set(slot, INPUT.hovered, false);
      } else {
        this.#pulseSlot[kept] = slot;
        this.#pulseFrame[kept] = this.#pulseFrame[i]!;
        this.#pulseHover[kept] = this.#pulseHover[i]!;
        kept++;
      }
    }
    this.#pulses = kept;
  }

  /** Forgets everything (the scene restarted). */
  clear(): void {
    this.flags.fill(0);
    this.focusSlot = -1;
    this.focusVisible = false;
    this.#pulses = 0;
    this.version++;
  }

  #set(slot: number, bit: number, on: boolean): void {
    if (slot < 0) return;
    if (slot >= this.flags.length) {
      if (!on) return;
      let n = this.flags.length;
      while (n <= slot) n *= 2;
      const f = new Uint8Array(n);
      f.set(this.flags);
      this.flags = f;
    }
    const before = this.flags[slot]!;
    const after = on ? before | bit : before & ~bit;
    if (after === before) return;
    this.flags[slot] = after;
    this.version++;
    for (let i = 0; i < this.#listeners.length; i++) this.#listeners[i]!(slot, bit, on);
  }
}
