/**
 * The values of the view models while the scene plays. The play frame reports changes (`{ t: "data", path, value }`),
 * including those a script made, and the Data panel shows them; an edit in the panel goes back to the frame at once.
 * Outside play `active` is false and the panel shows and edits the stored defaults of the document.
 */
import { batch, signal } from "@preact/signals-react";

/** A view model value. */
export type DataValue = number | string | boolean;

/** Where edits go: the play session. */
export interface DataSender {
  setData(path: string, value: DataValue): void;
  fire(path: string): void;
}

/**
 * Live view model values.
 *
 * @example
 * live.attach(session);
 * live.receive([["Player.hp", 50]]);
 * live.set("Player.hp", 60);
 */
export class LiveData {
  readonly active = signal(false);
  readonly values = signal<ReadonlyMap<string, DataValue>>(new Map());
  private sender: DataSender | null = null;

  /** Play started: edits are sent to `sender`, and the values are replaced as they arrive. */
  attach(sender: DataSender): void {
    batch(() => {
      this.sender = sender;
      this.values.value = new Map();
      this.active.value = true;
    });
  }

  /** Play stopped. */
  detach(): void {
    batch(() => {
      this.sender = null;
      this.active.value = false;
      this.values.value = new Map();
    });
  }

  /** Stores values reported by the frame (one message per animation frame carries every change). */
  receive(changes: Iterable<readonly [string, DataValue]>): void {
    if (!this.active.peek()) return;
    let next: Map<string, DataValue> | null = null;
    const cur = this.values.peek();
    for (const [path, value] of changes) {
      if (cur.get(path) === value && next === null) continue;
      next ??= new Map(cur);
      next.set(path, value);
    }
    if (next !== null) this.values.value = next;
  }

  /** An edit from the panel while playing: shown at once and sent to the frame. Returns false when not playing. */
  set(path: string, value: DataValue): boolean {
    if (!this.active.peek() || this.sender === null) return false;
    this.receive([[path, value]]);
    this.sender.setData(path, value);
    return true;
  }

  /** Fires a trigger in the running scene. */
  fire(path: string): boolean {
    if (!this.active.peek() || this.sender === null) return false;
    this.sender.fire(path);
    return true;
  }
}
