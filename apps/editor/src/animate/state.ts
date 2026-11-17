/**
 * The shared state of Animate mode: which timeline is open and where its playhead is, whether auto-key is on, the selected keys,
 * onion skin settings, which dock tab is showing, and what the machine preview reports. Plain signals only, so the stage (which
 * draws the onion skins and keeps the timeline pose) can read it without loading the timeline and graph editors, which come
 * in with the dock.
 */
import { signal } from "@preact/signals-react";
import type { OnionGhost } from "../stage/overlay";

/** The two editors of the dock. */
export type DockTab = "timeline" | "machine";

/** What the dock is previewing on the stage. */
export type PreviewKind = "off" | "timeline" | "machine";

/** Onion skin settings: how many frames before and after the playhead are drawn. */
export interface OnionSettings {
  on: boolean;
  before: number;
  after: number;
}

/** A machine as the preview reports it: its current state and the last transition it took (an index into its transitions, or -1). */
export interface MachineLive {
  state: string;
  transition: number;
}

/** The most frames shown on either side of the playhead. */
export const ONION_MAX = 4;

/**
 * Animate mode's signals.
 *
 * @example
 * editor.animate.frame.value = 4;
 */
export class AnimateState {
  /** The dock tab showing. */
  readonly tab = signal<DockTab>("timeline");
  /** The open timeline, or `null` when the file has none. */
  readonly timeline = signal<string | null>(null);
  /** The playhead, a frame of the open timeline. */
  readonly frame = signal(0);
  /** Auto-key: with it on, changing a property writes a key at the playhead. */
  readonly record = signal(false);
  readonly onion = signal<OnionSettings>({ on: false, before: 1, after: 1 });
  /** Ids of the selected keys (`track:frame`, see `keyId`). */
  readonly keys = signal<ReadonlySet<string>>(new Set());
  /** What the dock is previewing on the stage. */
  readonly preview = signal<PreviewKind>("off");
  /** The open machine of the graph, or `null`. */
  readonly machine = signal<string | null>(null);
  /** Live state of each machine while the preview or play runs. */
  readonly live = signal<ReadonlyMap<string, MachineLive>>(new Map());
  /** The onion skins on the stage, set by the timeline editor. */
  readonly ghosts = signal<readonly OnionGhost[]>([]);

  /** Forgets the open timeline, selection and preview (a different file was opened). */
  reset(): void {
    this.timeline.value = null;
    this.frame.value = 0;
    this.keys.value = new Set();
    this.preview.value = "off";
    this.machine.value = null;
    this.live.value = new Map();
    this.ghosts.value = [];
  }
}