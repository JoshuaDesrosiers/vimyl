/**
 * The stage controller: keeps the runtime on the stage in step with the document and turns pointer and key input into
 * document operations (select, move, resize, nudge, pan, zoom). It has no DOM of its own; `Stage.tsx` feeds it events and
 * paints what it reports.
 *
 * Edits that can be patched in place are applied to the live scene (`patches.ts`); anything else rebuilds the scene from the AST,
 * at most once per frame.
 */
import { batch, effect, signal } from "@preact/signals-react";
import type { SceneNode } from "@griddle/lang";
import type { CommandId } from "../app/shortcuts";
import type { Editor } from "../app/editor";
import type { Change } from "../commands/stack";
import type { Doc } from "../model/doc";
import { selKey, type SelItem } from "../model/selection";
import { findIn, findOwner, rootsOf } from "../model/tree";
import { announce } from "../theme/announce";
import { colliderShapes, type OverlayModel } from "./overlay";
import { patchesFor } from "./patches";
import { PREVIEW_ROOT, stageSource } from "./stage-file";
import { StageHost, type StageDeps } from "./stage-host";
import { StageModel } from "./stage-model";
import { handleAt, moveOps, nudge, resizable, resizeOps, resizeRect, topmostAt, type Handle, type Rect } from "./tools";
import { artDelta, cssToArt, cssToArtExact, type View } from "./viewport";

/** A pointer event, reduced to what the controller reads. Coordinates are CSS pixels relative to the stage's top-left. */
export interface StagePointer {
  x: number;
  y: number;
  button: number;
  shift: boolean;
  ctrl: boolean;
}

type Drag =
  | { kind: "pan"; startX: number; startY: number; panX: number; panY: number }
  | { kind: "move"; startX: number; startY: number; nodes: SceneNode[]; key: string; moved: boolean }
  | { kind: "resize"; startX: number; startY: number; node: SceneNode; handle: Handle; rect: Rect; key: string; moved: boolean };

/** Dependencies of the controller that the page provides. */
export interface ControllerDeps extends StageDeps {
  /** Runs `fn` once, soon (an animation frame). */
  schedule(fn: () => void): void;
}

/**
 * The stage controller.
 *
 * @example
 * const stage = new StageController(editor, deps);
 * const stop = stage.start();
 */
export class StageController {
  host: StageHost;
  readonly model = new StageModel();
  /** Increments when the overlay must be painted again (a swap, a redraw, a selection or a view change). */
  readonly tick = signal(0);
  readonly hover = signal<Rect | null>(null);
  /** The marching ants offset, in device pixels. */
  readonly phase = signal(0);
  /** Why the stage cannot show the file, or an empty string. */
  readonly problem = signal("");
  private drag: Drag | null = null;
  private pending = false;
  private inflight: Promise<boolean> | null = null;
  private offDoc: (() => void) | null = null;

  constructor(
    private readonly editor: Editor,
    private readonly deps: ControllerDeps,
  ) {
    this.host = this.makeHost();
  }

  private stopped = false;

  private makeHost(): StageHost {
    const host = new StageHost(this.deps);
    host.onFrame = (r) => {
      this.editor.stats.value = { ...this.editor.stats.peek(), ms: r.ms, entities: r.entities, backend: r.backend, scale: r.scale };
      this.bump();
    };
    host.onSwap = () => {
      const s = host.size();
      this.model.setArtboard(s.w, s.h);
      this.bump();
    };
    return host;
  }

  private bump(): void {
    this.tick.value = this.tick.peek() + 1;
  }

  private get doc(): Doc | null {
    return this.editor.doc.peek();
  }

  /** The owner (artboard or prefab) whose nodes are on the stage. */
  private get owner(): string | null {
    return this.editor.project.peek().activeOwner.peek();
  }

  /** Starts following the document. Returns the function that stops it. */
  start(): () => void {
    // A stopped controller can start again (React StrictMode mounts, unmounts and mounts): it gets a fresh host.
    if (this.stopped) {
      this.host = this.makeHost();
      this.stopped = false;
    }
    const offCmd = this.editor.onCommand((cmd) => this.command(cmd));
    const offFx = effect(() => {
      // Everything that needs a new scene: another document, another owner, post-fx toggled, a script changed a schema.
      const project = this.editor.project.value;
      void project.activeDoc.value;
      void project.activeOwner.value;
      void project.registry.value;
      void this.model.fx.value;
      this.rebuildLater();
    });
    const offDoc = effect(() => {
      const doc = this.editor.project.value.activeDoc.value;
      this.offDoc?.();
      this.offDoc = doc === null ? null : doc.onChange((c) => this.onChange(doc, c));
    });
    const offPreset = effect(() => {
      const p = this.editor.preset.value;
      this.host.applyPreset(p);
    });
    const offSel = effect(() => {
      void this.editor.project.value.selection.items.value;
      this.bump();
    });
    return () => {
      offCmd();
      offFx();
      offDoc();
      offPreset();
      offSel();
      this.offDoc?.();
      this.offDoc = null;
      this.host.dispose();
      this.stopped = true;
    };
  }

  private rebuildLater(): void {
    if (this.pending) return;
    this.pending = true;
    this.deps.schedule(() => {
      this.pending = false;
      this.inflight = this.rebuild().finally(() => {
        this.inflight = null;
      });
    });
  }

  /** Resolves when no rebuild is scheduled or running (tests and the play session wait on it). */
  async idle(): Promise<void> {
    while (this.pending || this.inflight !== null) {
      if (this.inflight !== null) await this.inflight;
      else await Promise.resolve();
    }
  }

  /** Mounts the current document on the stage now. */
  async rebuild(): Promise<boolean> {
    const doc = this.doc;
    const project = this.editor.project.peek();
    if (doc === null) return false;
    const src = stageSource(doc.file.peek(), this.owner, project.registry.peek(), { fx: this.model.fx.peek() });
    if (src === null) {
      this.problem.value = "This file has no artboard to show.";
      return false;
    }
    const ok = await this.host.rebuild(src, this.editor.preset.peek());
    const errors = this.host.diagnostics.filter((d) => d.severity === "error");
    this.problem.value = ok ? "" : errors.length > 0 ? `The stage cannot run this file: ${errors[0]!.message}` : this.problem.peek();
    return ok;
  }

  private onChange(doc: Doc, c: Change): void {
    const owner = this.owner;
    if (owner === null) return;
    const patches = patchesFor(c.ops, { owner, file: doc.file.peek(), registry: this.editor.project.peek().registry.peek() });
    if (patches === null || !this.host.apply(patches)) this.rebuildLater();
    else this.bump();
  }

  // ------------------------------------------------------------------ commands

  private command(cmd: CommandId): boolean {
    switch (cmd) {
      case "zoomIn":
        this.model.zoomStep(1);
        return true;
      case "zoomOut":
        this.model.zoomStep(-1);
        return true;
      case "zoomFit":
        this.model.fit();
        return true;
      default:
        return false;
    }
  }

  // ------------------------------------------------------------------ pointer

  private get view(): View {
    return this.model.view.peek();
  }

  /** The id of the selected node (single selection of the stage's owner), or `null`. */
  private selectedIds(): string[] {
    const owner = this.owner;
    return this.editor.project
      .peek()
      .selection.items.peek()
      .flatMap((s) => (s.kind === "node" && s.owner === owner ? [s.id] : []));
  }

  private itemFor(id: string): SelItem | null {
    const owner = this.owner;
    if (owner === null) return null;
    if (id === PREVIEW_ROOT && this.host.isPrefabRoot(id)) return { kind: "prefab", name: owner };
    return { kind: "node", owner, id };
  }

  /** The rectangles of the selected nodes, for outlines. */
  selectedRects(): Rect[] {
    const out: Rect[] = [];
    const owner = this.owner;
    for (const s of this.editor.project.peek().selection.items.peek()) {
      const id = s.kind === "node" ? (s.owner === owner ? s.id : null) : this.host.mounted?.rootId ?? null;
      if (id === null) continue;
      const r = this.host.rectOf(id);
      if (r !== null) out.push(r);
    }
    return out;
  }

  private nodesOf(ids: readonly string[]): SceneNode[] {
    const doc = this.doc;
    const owner = this.owner;
    if (doc === null || owner === null) return [];
    const o = findOwner(doc.file.peek(), owner);
    if (o === null) return [];
    return ids.flatMap((id) => {
      const n = findIn(rootsOf(o), id);
      return n === null ? [] : [n];
    });
  }

  /** The rectangle that gets resize handles: the single selected node, when its form has a size. */
  private handleTarget(): { node: SceneNode; rect: Rect } | null {
    const ids = this.selectedIds();
    if (ids.length !== 1) return null;
    const node = this.nodesOf(ids)[0];
    const rect = this.host.rectOf(ids[0]!);
    return node !== undefined && rect !== null && resizable(node) ? { node, rect } : null;
  }

  pointerDown(p: StagePointer): void {
    // While the scene plays the frame owns the board; the stage only pans and zooms.
    const playing = this.editor.play.state.peek() !== "stopped";
    const space = this.editor.space.active;
    if (p.button === 1 || (p.button === 0 && space)) {
      this.editor.space.markPanned();
      this.drag = { kind: "pan", startX: p.x, startY: p.y, panX: this.model.panX.peek(), panY: this.model.panY.peek() };
      return;
    }
    if (p.button !== 0 || playing) return;
    const exact = cssToArtExact(this.view, p.x, p.y);
    const ht = this.handleTarget();
    if (ht !== null) {
      const h = handleAt(ht.rect, exact.x, exact.y, this.view.zoom / this.view.dpr);
      if (h !== null) {
        this.drag = { kind: "resize", startX: p.x, startY: p.y, node: ht.node, handle: h, rect: ht.rect, key: `resize:${ht.node.id}`, moved: false };
        return;
      }
    }
    const art = cssToArt(this.view, p.x, p.y);
    const id = topmostAt(this.host.boxes(), art.x, art.y);
    const sel = this.editor.project.peek().selection;
    if (id === null) {
      if (!p.shift && !p.ctrl) sel.clear();
      return;
    }
    const item = this.itemFor(id);
    if (item === null) return;
    if (p.shift || p.ctrl) {
      sel.toggle(item);
      return;
    }
    if (!sel.keys.peek().has(selKey(item))) sel.set([item]);
    const ids = this.selectedIds();
    const nodes = this.nodesOf(ids);
    if (nodes.length > 0 && item.kind === "node") this.drag = { kind: "move", startX: p.x, startY: p.y, nodes, key: `move:${ids.join(",")}`, moved: false };
  }

  pointerMove(p: StagePointer): void {
    const art = cssToArt(this.view, p.x, p.y);
    const a = this.model.artboard.peek();
    const inside = art.x >= 0 && art.y >= 0 && art.x < a.w && art.y < a.h;
    this.editor.cursor.value = inside ? art : null;
    const d = this.drag;
    if (d === null) {
      const id = topmostAt(this.host.boxes(), art.x, art.y);
      const r = id === null ? null : this.host.rectOf(id);
      const cur = this.hover.peek();
      if ((r === null) !== (cur === null) || (r !== null && cur !== null && (r.x !== cur.x || r.y !== cur.y || r.w !== cur.w || r.h !== cur.h))) {
        this.hover.value = r;
        this.bump();
      }
      return;
    }
    if (d.kind === "pan") {
      const dpr = this.view.dpr;
      this.model.setPan(d.panX + Math.round((p.x - d.startX) * dpr), d.panY + Math.round((p.y - d.startY) * dpr));
      return;
    }
    const doc = this.doc;
    const owner = this.owner;
    if (doc === null || owner === null) return;
    const { dx, dy } = artDelta(this.view, d.startX, d.startY, p.x, p.y);
    if (!d.moved && dx === 0 && dy === 0) return;
    if (!d.moved) {
      d.moved = true;
      doc.history.beginGesture(d.key);
    }
    if (d.kind === "move") {
      doc.run("Move", moveOps(owner, d.nodes, dx, dy), { coalesce: d.key });
    } else {
      const next = resizeRect(d.rect, d.handle, dx, dy);
      doc.run("Resize", resizeOps(owner, d.node, d.rect, next), { coalesce: d.key });
    }
  }

  pointerUp(): void {
    const d = this.drag;
    this.drag = null;
    if (d === null || d.kind === "pan") return;
    if (d.moved) {
      this.doc?.history.endGesture();
      const n = d.kind === "move" ? d.nodes.length : 1;
      const first = d.kind === "move" ? d.nodes[0] : d.node;
      announce(d.kind === "move" ? `Moved ${n === 1 ? first!.id : `${n} nodes`}` : `Resized ${first!.id}`);
    }
  }

  /** Whether a drag is in progress. */
  get dragging(): boolean {
    return this.drag !== null;
  }

  /** Ctrl+wheel zoom around the pointer; returns true when the wheel was used for zooming. */
  wheel(p: StagePointer, deltaY: number, ctrl: boolean): boolean {
    if (!ctrl || deltaY === 0) return false;
    this.model.zoomStep(deltaY < 0 ? 1 : -1, { x: p.x, y: p.y });
    return true;
  }

  /** Arrow keys nudge the selection by one pixel (eight with Shift). Returns true when the key was used. */
  key(e: { key: string; shiftKey: boolean }): boolean {
    const n = nudge(e.key, e.shiftKey);
    if (this.editor.play.state.peek() !== "stopped") return false;
    const doc = this.doc;
    const owner = this.owner;
    if (n === null || doc === null || owner === null) return false;
    const ids = this.selectedIds();
    const nodes = this.nodesOf(ids);
    if (nodes.length === 0) return false;
    doc.run("Move", moveOps(owner, nodes, n.dx, n.dy), { coalesce: `nudge:${ids.join(",")}` });
    return true;
  }

  // ------------------------------------------------------------------ overlay

  /** What to paint on the overlay now. */
  overlayModel(): OverlayModel {
    const doc = this.doc;
    const owner = this.owner;
    const a = this.model.artboard.peek();
    const view = this.view;
    const ht = this.handleTarget();
    let colliders: OverlayModel["colliders"] = [];
    if (this.model.colliders.peek() && doc !== null && owner !== null) {
      colliders = colliderShapes(doc.file.peek(), owner, this.editor.project.peek().registry.peek(), (id) => this.host.rectOf(id));
    }
    return { view, w: a.w, h: a.h, selection: this.selectedRects(), handlesFor: ht === null ? null : ht.rect, hover: this.hover.peek(), grid: this.model.grid.peek(), colliders, phase: this.phase.peek() };
  }

  /** Advances the marching ants by one frame step. Call from a timer, never when the user prefers reduced motion. */
  stepAnts(): void {
    batch(() => {
      this.phase.value = (this.phase.peek() + 2) % 8;
      this.bump();
    });
  }
}
