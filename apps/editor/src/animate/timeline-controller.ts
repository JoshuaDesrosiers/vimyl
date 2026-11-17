/**
 * The timeline editor's controller: the open timeline, the playhead, the key selection and every edit, as commands on the document.
 * It keeps the stage in step: while the Timeline tab of the dock is showing, the stage shows the pose at the playhead (`StageHost.scrub`)
 * and the onion skins; leaving restores the rest pose. It also plays a timeline alone on the stage, and installs auto-key.
 *
 * No DOM here: the panels read its signals and call its methods, and tests drive it with a fake clock and a fake stage.
 */
import { batch, computed, effect, signal, type ReadonlySignal } from "@preact/signals-react";
import type { PropKind, SceneNode, TimelineNode, Value } from "@griddle/lang";
import { propAccessor } from "@griddle/core";
import type { Editor } from "../app/editor";
import type { Doc } from "../model/doc";
import type { Op } from "../model/ops";
import { findNode, findOwner, rootsOf, walk } from "../model/tree";
import { announce } from "../theme/announce";
import type { OnionGhost } from "../stage/overlay";
import { ONION_MAX } from "./state";
import { describeValue, kindOf, propsOfType, valueOfRaw } from "./animatable";
import { autoKey } from "./auto-key";
import { browserClock, type Clock } from "./clock";
import { clampFrame } from "./grid-layout";
import "./timeline-ops";
import { astIndexOf, sigOf } from "./machine-live";
import {
  existingRefs,
  freshTimelineName,
  indexOfKey,
  keyId,
  keysInBox,
  moveKeys,
  neighborKey,
  newTimeline,
  parseKeyId,
  valueAt,
  type KeyRef,
} from "./timeline-model";

/** How a click changes the key selection. */
export type SelectMode = "set" | "toggle" | "add";

/** A cell the keyboard or pointer is on: a track row and a frame. */
export interface Cell {
  track: number;
  frame: number;
}

/**
 * Drives Animate mode's timeline.
 *
 * @example
 * const c = new TimelineController(editor);
 * const stop = c.start();
 * c.scrub(4);
 * c.addKey(0, 4);
 */
export class TimelineController {
  /** Every timeline of the active document, in file order. */
  readonly timelines: ReadonlySignal<readonly TimelineNode[]>;
  /** The open timeline, or `null`. */
  readonly active: ReadonlySignal<TimelineNode | null>;
  /** The cell the grid's keyboard focus is on. */
  readonly cell = signal<Cell>({ track: 0, frame: 0 });

  /** Where a Shift+arrow box selection started, or `null`. */
  anchor: Cell | null = null;

  private posed = false;
  private stopPreviewLoop: (() => void) | null = null;
  private previewStart = { frame: 0, at: 0 };
  private stopPoll: (() => void) | null = null;
  private lastSwaps = -1;

  constructor(
    private readonly editor: Editor,
    private readonly clock: Clock = browserClock(),
  ) {
    this.timelines = computed(() => {
      const file = editor.doc.value?.file.value;
      return file === undefined ? [] : file.decls.filter((d): d is TimelineNode => d.kind === "timeline");
    });
    this.active = computed(() => {
      const name = editor.animate.timeline.value;
      return this.timelines.value.find((t) => t.name === name) ?? null;
    });
  }

  private get a() {
    return this.editor.animate;
  }

  private get doc(): Doc | null {
    return this.editor.doc.peek();
  }

  private get stage() {
    return this.editor.stage.peek();
  }

  /** The open timeline now (not tracked by effects). */
  private current(): TimelineNode | null {
    const name = this.a.timeline.peek();
    return this.timelines.peek().find((t) => t.name === name) ?? null;
  }

  // ------------------------------------------------------------------ lifecycle

  /** Starts keeping the stage, auto-key and the open timeline in step. Returns the function that stops it. */
  start(): () => void {
    const offs: (() => void)[] = [];

    // The open timeline is always one the file has, or null; the playhead is always inside it.
    offs.push(
      effect(() => {
        const list = this.timelines.value;
        const name = this.a.timeline.peek();
        if (name === null || !list.some((t) => t.name === name)) this.a.timeline.value = list[0]?.name ?? null;
        const tl = list.find((t) => t.name === this.a.timeline.peek());
        if (tl !== undefined) {
          const f = this.a.frame.peek();
          if (f >= tl.frames) this.a.frame.value = tl.frames - 1;
          const keys = this.a.keys.peek();
          if (keys.size > 0) {
            const live = new Set([...keys].filter((id) => {
              const r = parseKeyId(id);
              return r !== null && tl.tracks[r.track] !== undefined && indexOfKey(tl.tracks[r.track]!.keys, r.frame) >= 0;
            }));
            if (live.size !== keys.size) this.a.keys.value = live;
          }
        }
      }),
    );

    // The pose and the onion skins follow the playhead, the tab, the mode and the rebuilt scene.
    offs.push(
      effect(() => {
        const mode = this.editor.layout.mode.value;
        const tab = this.a.tab.value;
        const preview = this.a.preview.value;
        const playing = this.editor.play.state.value;
        const stage = this.editor.stage.value;
        const name = this.a.timeline.value;
        const frame = this.a.frame.value;
        const swaps = stage?.swaps.value ?? 0;
        void this.a.onion.value;
        void this.editor.project.value.selection.items.value;
        const want = mode === "animate" && tab === "timeline" && preview !== "machine" && playing === "stopped" && name !== null && this.active.peek() !== null;
        if (stage === null) return;
        if (want) {
          const swapped = swaps !== this.lastSwaps;
          this.lastSwaps = swaps;
          const pose = stage.host.pose;
          if (swapped || pose === null || pose.name !== name || pose.frame !== frame) stage.host.scrub(name, frame);
          this.posed = true;
          this.refreshOnion(name, frame);
        } else {
          this.lastSwaps = swaps;
          if (this.posed && preview !== "machine") {
            this.posed = false;
            stage.restorePose();
          }
          if (this.a.ghosts.peek().length > 0) this.a.ghosts.value = [];
        }
      }),
    );

    // A scene rebuilt while the machine preview runs starts paused: set it going again.
    offs.push(
      effect(() => {
        const stage = this.editor.stage.value;
        void stage?.swaps.value;
        if (this.a.preview.peek() === "machine") this.playMachine();
      }),
    );

    // Auto-key on the active document's command stack.
    offs.push(
      effect(() => {
        const doc = this.editor.doc.value;
        if (doc === null) return;
        doc.history.rewrite = (ops) => this.rewrite(doc, ops);
        return () => {
          if (doc.history.rewrite !== null) doc.history.rewrite = null;
        };
      }),
    );
    offs.push(
      effect(() => {
        const stage = this.editor.stage.value;
        if (stage === null) return;
        stage.poseBase = (nodes) => this.rebase(nodes);
        return () => {
          stage.poseBase = null;
        };
      }),
    );

    return () => {
      for (const off of offs) off();
      this.stopAll();
      const stage = this.stage;
      if (this.posed && stage !== null) stage.restorePose();
      this.posed = false;
      batch(() => {
        this.a.ghosts.value = [];
        this.a.preview.value = "off";
        this.a.live.value = new Map();
      });
    };
  }

  // ------------------------------------------------------------------ auto-key

  /** The command stack's rewrite: with auto-key on in Animate mode, property edits become keys at the playhead. */
  private rewrite(doc: Doc, ops: readonly Op[]): readonly Op[] {
    if (!this.a.record.peek() || this.editor.layout.mode.peek() !== "animate") return ops;
    const timeline = this.a.timeline.peek();
    const owner = this.editor.project.peek().activeOwner.peek();
    if (timeline === null || owner === null) return ops;
    return autoKey(ops, { file: doc.file.peek(), owner, timeline, frame: this.a.frame.peek() });
  }

  /** While recording, the nodes a drag starts from are where the scene shows them now, not where their own value says. */
  private rebase(nodes: SceneNode[]): SceneNode[] {
    if (!this.a.record.peek() || this.editor.layout.mode.peek() !== "animate" || this.a.timeline.peek() === null) return nodes;
    const scene = this.stage?.host.player?.scene;
    if (scene === undefined) return nodes;
    return nodes.map((n) => {
      const live = scene.find(n.id);
      const at = n.props.at;
      if (live === null || at === undefined || at.t !== "vec" || (live.x === at.x && live.y === at.y)) return n;
      return { ...n, props: { ...n.props, at: { t: "vec", x: live.x, y: live.y } } };
    });
  }

  // ------------------------------------------------------------------ the playhead

  /** Moves the playhead to `frame` (clamped to the timeline). Scrubbing pauses the preview. */
  scrub(frame: number): void {
    const tl = this.current();
    if (tl === null) return;
    if (this.a.preview.peek() === "timeline") this.stopPreview(false);
    const f = clampFrame(frame, tl.frames);
    if (f !== this.a.frame.peek()) this.a.frame.value = f;
  }

  /** Steps the playhead by `n` frames. */
  step(n: number): void {
    this.scrub(this.a.frame.peek() + n);
  }

  /** The playhead on a frame, and the keyboard cell on the same frame. */
  moveCell(track: number, frame: number): void {
    const tl = this.current();
    if (tl === null) return;
    const t = tl.tracks.length === 0 ? 0 : Math.max(0, Math.min(tl.tracks.length - 1, track));
    const f = clampFrame(frame, tl.frames);
    const cur = this.cell.peek();
    if (cur.track !== t || cur.frame !== f) this.cell.value = { track: t, frame: f };
    this.scrub(f);
  }

  /** The sentence a screen reader says for a cell: `ghost y, frame 4, key value -2`. */
  describeCell(c: Cell): string {
    const tl = this.current();
    const track = tl?.tracks[c.track];
    if (tl === null || track === undefined) return `frame ${c.frame}, no tracks`;
    const i = indexOfKey(track.keys, c.frame);
    const name = `${track.node} ${track.prop}`;
    if (i >= 0) return `${name}, frame ${c.frame}, key value ${describeValue(track.keys[i]!.value)}`;
    const held = valueAt(track, c.frame);
    return held === null ? `${name}, frame ${c.frame}, no key` : `${name}, frame ${c.frame}, holds ${describeValue(held)}`;
  }

  // ------------------------------------------------------------------ the key selection

  /** The selected keys that exist, as references. */
  selectedRefs(): KeyRef[] {
    const tl = this.current();
    if (tl === null) return [];
    const refs: KeyRef[] = [];
    for (const id of this.a.keys.peek()) {
      const r = parseKeyId(id);
      if (r !== null) refs.push(r);
    }
    return existingRefs(tl, refs);
  }

  /** Selects keys: replaces the selection, toggles each given key, or adds to it. */
  selectKeys(refs: readonly KeyRef[], mode: SelectMode = "set"): void {
    const next = mode === "set" ? new Set<string>() : new Set(this.a.keys.peek());
    for (const r of refs) {
      const id = keyId(r.track, r.frame);
      if (mode === "toggle" && next.has(id)) next.delete(id);
      else next.add(id);
    }
    this.a.keys.value = next;
  }

  clearSelection(): void {
    if (this.a.keys.peek().size > 0) this.a.keys.value = new Set();
  }

  /** Selects every key of the timeline. */
  selectAll(): void {
    const tl = this.current();
    if (tl === null) return;
    this.a.keys.value = new Set(tl.tracks.flatMap((t, i) => t.keys.map((k) => keyId(i, k.frame))));
    announce(`Selected ${this.a.keys.peek().size} keys`);
  }

  /** Selects the keys in a box of tracks and frames (both ends inclusive). */
  boxSelect(track0: number, track1: number, frame0: number, frame1: number, mode: SelectMode = "set"): void {
    const tl = this.current();
    if (tl === null) return;
    this.selectKeys(keysInBox(tl, track0, track1, frame0, frame1), mode === "toggle" ? "add" : mode);
  }

  // ------------------------------------------------------------------ edits

  private run(label: string, ops: readonly Op[], coalesce?: string): boolean {
    const doc = this.doc;
    if (doc === null) return false;
    // Timeline edits are made on the timeline itself: auto-key must not turn them into more keys.
    const stack = doc.history;
    const rewrite = stack.rewrite;
    stack.rewrite = null;
    try {
      return doc.run(label, ops, coalesce === undefined ? undefined : { coalesce });
    } finally {
      stack.rewrite = rewrite;
    }
  }

  /** The value a new key on a track gets: what the track holds there, else what the node shows now. */
  private valueForNewKey(tl: TimelineNode, track: number, frame: number): Value | null {
    const t = tl.tracks[track];
    if (t === undefined) return null;
    const held = valueAt(t, frame);
    if (held !== null) return held;
    const scene = this.stage?.host.player?.scene;
    const node = scene?.find(t.node) ?? null;
    const acc = propAccessor(t.prop);
    const type = this.nodeType(t.node);
    const kind = type === null ? null : kindOf(type, t.prop);
    if (node !== null && acc !== null && kind !== null) return valueOfRaw(kind, acc.get(node));
    return this.defaultValue(kind);
  }

  /** A value for a track whose node is not in the scene: numbers and text have an obvious one, names of sprites and colors do not. */
  private defaultValue(kind: PropKind | null): Value | null {
    if (kind === "number" || kind === "visible") return { t: "num", v: 0 };
    return kind === "str" ? { t: "str", v: "" } : null;
  }

  private nodeType(id: string): SceneNode["nodeType"] | null {
    const doc = this.doc;
    const owner = this.editor.project.peek().activeOwner.peek();
    if (doc === null || owner === null) return null;
    const o = findOwner(doc.file.peek(), owner);
    if (o === null) return null;
    let found: SceneNode["nodeType"] | null = null;
    walk(rootsOf(o), (n) => {
      if (n.id === id) found = n.nodeType;
    });
    return found;
  }

  /** Adds a key at `frame` of the track at index `track`, holding the track's value there (or the node's), and selects it. */
  addKey(track: number, frame: number): boolean {
    const tl = this.current();
    const t = tl?.tracks[track];
    if (tl === null || t === undefined || frame < 0 || frame >= tl.frames) return false;
    if (indexOfKey(t.keys, frame) >= 0) {
      this.selectKeys([{ track, frame }], "set");
      return false;
    }
    const value = this.valueForNewKey(tl, track, frame);
    if (value === null) {
      announce(`${t.node} ${t.prop} has no value to key here`);
      return false;
    }
    const ok = this.run(`Add key ${t.node}.${t.prop} at ${frame}`, [{ t: "setKey", timeline: tl.name, node: t.node, prop: t.prop, frame, value }]);
    if (ok) {
      this.selectKeys([{ track, frame }], "set");
      announce(`Key added: ${t.node} ${t.prop}, frame ${frame}, value ${describeValue(value)}`);
    }
    return ok;
  }

  /** Adds a key on the focused track at the playhead (the K key). */
  addKeyAtPlayhead(track = this.cell.peek().track): boolean {
    return this.addKey(track, this.a.frame.peek());
  }

  /** Deletes the selected keys, or the key under the keyboard cell when none is selected. */
  deleteSelected(): boolean {
    const tl = this.current();
    if (tl === null) return false;
    let refs = this.selectedRefs();
    if (refs.length === 0) {
      const c = this.cell.peek();
      const t = tl.tracks[c.track];
      if (t !== undefined && indexOfKey(t.keys, c.frame) >= 0) refs = [{ track: c.track, frame: c.frame }];
    }
    if (refs.length === 0) return false;
    const ok = this.run(refs.length === 1 ? "Delete key" : `Delete ${refs.length} keys`, [{ t: "deleteKeys", timeline: tl.name, refs }]);
    if (ok) {
      this.clearSelection();
      announce(refs.length === 1 ? "Key deleted" : `${refs.length} keys deleted`);
    }
    return ok;
  }

  /**
   * Moves the selected keys by `delta` frames, or copies them (Alt+drag). The selection follows the keys. Returns the frames the
   * keys moved by after clamping to the timeline.
   */
  moveSelected(delta: number, copy = false, coalesce?: string): number {
    const tl = this.current();
    const refs = this.selectedRefs();
    if (tl === null || refs.length === 0) return 0;
    const result = moveKeys(tl, refs, delta, copy);
    if (result.timeline === tl) return 0;
    const ok = this.run(copy ? "Duplicate keys" : refs.length === 1 ? "Move key" : `Move ${refs.length} keys`, [{ t: "moveKeys", timeline: tl.name, refs, delta, copy }], coalesce);
    if (!ok) return 0;
    this.selectKeys(result.moved, "set");
    const first = result.moved[0]!;
    announce(`${copy ? "Copied" : "Moved"} ${refs.length === 1 ? "key" : `${refs.length} keys`} to frame ${first.frame}`);
    return first.frame - [...refs].sort((x, y) => x.track - y.track || x.frame - y.frame)[0]!.frame;
  }

  /** Adds a track `node.prop` to the open timeline. */
  addTrack(node: string, prop: string): boolean {
    const tl = this.current();
    if (tl === null) return false;
    const ok = this.run(`Add track ${node}.${prop}`, [{ t: "addTrack", timeline: tl.name, node, prop }]);
    if (ok) {
      const next = this.current();
      const at = next === null ? -1 : next.tracks.findIndex((t) => t.node === node && t.prop === prop);
      if (at >= 0) this.cell.value = { track: at, frame: this.a.frame.peek() };
      announce(`Track added: ${node} ${prop}`);
    }
    return ok;
  }

  removeTrack(index: number): boolean {
    const tl = this.current();
    const t = tl?.tracks[index];
    if (tl === null || t === undefined) return false;
    const ok = this.run(`Remove track ${t.node}.${t.prop}`, [{ t: "removeTrack", timeline: tl.name, node: t.node, prop: t.prop }]);
    if (ok) {
      this.clearSelection();
      const n = tl.tracks.length - 1;
      const c = this.cell.peek();
      if (c.track >= n) this.cell.value = { track: Math.max(0, n - 1), frame: c.frame };
      announce(`Track removed: ${t.node} ${t.prop}`);
    }
    return ok;
  }

  setProps(props: { frames?: number; fps?: number; loop?: boolean }): boolean {
    const tl = this.current();
    if (tl === null) return false;
    return this.run("Timeline settings", [{ t: "setTimelineProps", timeline: tl.name, ...props }], "timeline-props");
  }

  /** Adds an empty timeline to the file and opens it. */
  newTimeline(): string | null {
    const doc = this.doc;
    if (doc === null) return null;
    const file = doc.file.peek();
    const name = freshTimelineName(new Set(file.decls.flatMap((d) => (d.kind === "timeline" ? [d.name] : []))));
    // After the last timeline, or before the first machine, or at the end.
    let at = file.decls.length;
    for (let i = 0; i < file.decls.length; i++) if (file.decls[i]!.kind === "machine") {
      at = i;
      break;
    }
    const ok = doc.run(`New timeline ${name}`, [{ t: "insertDecl", index: at, decl: newTimeline(name) }]);
    if (!ok) return null;
    batch(() => {
      this.a.timeline.value = name;
      this.a.frame.value = 0;
      this.a.keys.value = new Set();
    });
    announce(`Timeline ${name} added`);
    return name;
  }

  /** Opens another timeline of the file. */
  open(name: string): void {
    if (!this.timelines.peek().some((t) => t.name === name)) return;
    this.stopPreview(false);
    batch(() => {
      this.a.timeline.value = name;
      this.a.frame.value = 0;
      this.a.keys.value = new Set();
      this.cell.value = { track: 0, frame: 0 };
    });
  }

  /** The animatable properties of the selected node that the open timeline has no track for yet. */
  addableTracks(): { node: string; prop: string; kind: PropKind }[] {
    const tl = this.current();
    const doc = this.doc;
    const owner = this.editor.project.peek().activeOwner.peek();
    if (tl === null || doc === null || owner === null) return [];
    const out: { node: string; prop: string; kind: PropKind }[] = [];
    for (const item of this.editor.project.peek().selection.items.peek()) {
      if (item.kind !== "node" || item.owner !== owner) continue;
      const n = findNode(doc.file.peek(), { owner, id: item.id });
      if (n === null) continue;
      for (const p of propsOfType(n.nodeType)) {
        if (!tl.tracks.some((t) => t.node === n.id && t.prop === p.prop)) out.push({ node: n.id, prop: p.prop, kind: p.kind });
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ navigation by keys

  /** Jumps the keyboard cell to the next (`dir` 1) or previous (-1) key of its track. */
  jumpKey(dir: 1 | -1): void {
    const tl = this.current();
    const c = this.cell.peek();
    const t = tl?.tracks[c.track];
    if (t === undefined) return;
    const f = neighborKey(t, c.frame, dir);
    if (f !== null) this.moveCell(c.track, f);
  }

  // ------------------------------------------------------------------ onion skin

  private refreshOnion(name: string, frame: number): void {
    const o = this.a.onion.peek();
    const stage = this.stage;
    const tl = this.current();
    if (!o.on || stage === null || tl === null) {
      if (this.a.ghosts.peek().length > 0) this.a.ghosts.value = [];
      return;
    }
    const owner = this.editor.project.peek().activeOwner.peek();
    const sel = this.editor.project.peek().selection.items.peek();
    const item = sel.find((s) => s.kind === "node" && s.owner === owner);
    if (item === undefined || item.kind !== "node") {
      if (this.a.ghosts.peek().length > 0) this.a.ghosts.value = [];
      return;
    }
    const frames: number[] = [];
    for (let k = Math.min(o.before, ONION_MAX); k >= 1; k--) if (frame - k >= 0) frames.push(frame - k);
    for (let k = 1; k <= Math.min(o.after, ONION_MAX); k++) if (frame + k < tl.frames) frames.push(frame + k);
    const ghosts = stage.host.ghostsAt(name, frames, item.id, frame).filter((g): g is OnionGhost => g !== null);
    this.a.ghosts.value = ghosts;
  }

  setOnion(change: Partial<{ on: boolean; before: number; after: number }>): void {
    const cur = this.a.onion.peek();
    const clamp = (n: number) => Math.max(0, Math.min(ONION_MAX, Math.trunc(n)));
    this.a.onion.value = {
      on: change.on ?? cur.on,
      before: change.before === undefined ? cur.before : clamp(change.before),
      after: change.after === undefined ? cur.after : clamp(change.after),
    };
    const o = this.a.onion.peek();
    announce(o.on ? `Onion skin on, ${o.before} before and ${o.after} after` : "Onion skin off");
  }

  // ------------------------------------------------------------------ preview

  /** Plays or stops the preview of the open tab: the timeline alone, or the whole machine. */
  togglePreview(): void {
    if (this.editor.play.state.peek() !== "stopped") return;
    const kind = this.a.tab.peek();
    if (this.a.preview.peek() !== "off") this.stopPreview(true);
    else if (kind === "timeline") this.startTimelinePreview();
    else this.startMachinePreview();
  }

  startTimelinePreview(): void {
    const tl = this.current();
    if (tl === null || this.a.preview.peek() !== "off") return;
    this.previewStart = { frame: this.a.frame.peek(), at: this.clock.now() };
    this.a.preview.value = "timeline";
    announce(`Playing ${tl.name}`);
    const tick = () => {
      this.stopPreviewLoop = null;
      const cur = this.current();
      if (cur === null || this.a.preview.peek() !== "timeline") return;
      const elapsed = this.clock.now() - this.previewStart.at;
      const raw = this.previewStart.frame + Math.floor((elapsed * cur.fps) / 1000);
      let ended = false;
      let f = raw;
      if (cur.loop) f = raw % cur.frames;
      else if (raw >= cur.frames - 1) {
        f = cur.frames - 1;
        ended = true;
      }
      if (f !== this.a.frame.peek()) this.a.frame.value = f;
      if (ended) {
        this.a.preview.value = "off";
        announce(`${cur.name} ended`);
        return;
      }
      this.stopPreviewLoop = this.clock.frame(tick);
    };
    this.stopPreviewLoop = this.clock.frame(tick);
  }

  startMachinePreview(): void {
    if (this.a.preview.peek() !== "off" || this.stage?.host.player === null || this.stage === null) return;
    this.a.preview.value = "machine";
    announce("Machine preview running");
    if (this.posed) {
      // The scene shows a timeline pose: rebuild it first, and the swap starts the machine.
      this.posed = false;
      this.stage.restorePose();
    } else this.playMachine();
  }

  /** Sets the machine going on the stage's player and watches it. */
  private playMachine(): void {
    const player = this.stage?.host.player;
    if (player === null || player === undefined) return;
    player.play();
    this.stopPoll?.();
    const poll = () => {
      this.stopPoll = null;
      if (this.a.preview.peek() !== "machine") return;
      this.pollMachines();
      this.stopPoll = this.clock.frame(poll);
    };
    this.pollMachines();
    this.stopPoll = this.clock.frame(poll);
  }

  /** Reads each machine's state and last transition from the scene and publishes the ones that changed. */
  pollMachines(): void {
    const player = this.stage?.host.player;
    if (player === null || player === undefined) return;
    const doc = this.doc;
    const cur = this.a.live.peek();
    let next: Map<string, { state: string; transition: number }> | null = null;
    for (const runner of player.scene.machines) {
      const m = runner.machine;
      const state = m.states[m.state] ?? "";
      const decl = doc?.file.peek().decls.find((d) => d.kind === "machine" && d.name === m.name);
      const transition = decl !== undefined && decl.kind === "machine" ? astIndexOf(decl, sigOf(m, m.lastTransition)) : -1;
      const old = cur.get(m.name);
      if (old === undefined || old.state !== state || old.transition !== transition) {
        next ??= new Map(cur);
        next.set(m.name, { state, transition });
      }
    }
    if (next !== null) this.a.live.value = next;
    this.stage?.refresh();
  }

  /** True while a preview (timeline or machine) runs. */
  isPreviewing(): boolean {
    return this.a.preview.peek() !== "off";
  }

  /** Stops the preview. `restore`: the timeline preview returns to where it started; the machine preview rebuilds the rest pose. */
  stopPreview(restore: boolean): void {
    const kind = this.a.preview.peek();
    if (kind === "off") return;
    this.stopAll();
    this.a.preview.value = "off";
    if (kind === "timeline") {
      if (restore) this.a.frame.value = this.previewStart.frame;
      announce("Stopped");
    } else {
      this.stage?.host.player?.pause();
      this.a.live.value = new Map();
      this.stage?.restorePose();
      announce("Machine preview stopped, rest pose restored");
    }
  }

  private stopAll(): void {
    this.stopPreviewLoop?.();
    this.stopPreviewLoop = null;
    this.stopPoll?.();
    this.stopPoll = null;
  }

  /** Fires a trigger of a view model in the running preview (`Player.isHurt`). Returns false when nothing runs. */
  fire(path: string): boolean {
    if (this.a.preview.peek() !== "machine") return false;
    return this.stage?.host.player?.fire(path) ?? false;
  }
}
