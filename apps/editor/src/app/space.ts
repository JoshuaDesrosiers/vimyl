/**
 * The Space key does two jobs: Space plus a drag pans the stage, and Space alone toggles play. The first press only
 * arms the gesture; the key release decides. If a pan happened while it was held, nothing else happens; otherwise
 * releasing it is a tap and toggles play.
 */
export class SpaceGesture {
  private held = false;
  private panned = false;

  /** True while Space is down (the stage shows the grab cursor and a drag pans). */
  get active(): boolean {
    return this.held;
  }

  /** Space went down. Returns false for auto-repeat (a held key must not re-arm the gesture). */
  down(): boolean {
    if (this.held) return false;
    this.held = true;
    this.panned = false;
    return true;
  }

  /** The stage panned while Space was held: the release will not toggle play. */
  markPanned(): void {
    if (this.held) this.panned = true;
  }

  /** Space went up. Returns true when it was a tap (no pan) and play should toggle. */
  up(): boolean {
    if (!this.held) return false;
    this.held = false;
    const tap = !this.panned;
    this.panned = false;
    return tap;
  }

  /** The window lost focus with the key down: forget the gesture without toggling anything. */
  cancel(): void {
    this.held = false;
    this.panned = false;
  }
}
