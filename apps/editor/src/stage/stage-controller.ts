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
import type { PaintKey, PaintKeys } from "../paint/keys";
import type { PaintController, PaintHost } from "../paint/paint-controller";
import { announce } from "../theme/announce";
import { colliderShapes, type OverlayModel } from "./overlay";
import { patchesFor } from "./patches";
import { PREVIEW_ROOT, stageSource } from "./stage-file";
import { StageHost, type StageDeps } from "./stage-host";
import { StageModel } from "./stage-model";
import { handleAt, moveOps, nudge, resizable, resizeOps, resizeRect, topmostAt, type Handle, type Rect } from "./tools";
import { artDelta, cssToArt, cssToArtExact, type View } from "./viewport";

/** A paint press that came before the painting code was loaded, with the stroke that followed it. */
interface PendingPress {
  art: { x: number; y: number };
  button: number;
  shift: boolean;
  alt: boolean;
  /** Pixels the pointer moved over after the press. */
  moves: { x: number; y: number }[];
  /** The button was released before the code loaded. */
  released: boolean;
}

/** A pointer event, reduced to what the controller reads. Coordinates are CSS pixels relative to the stage's top-left. */
export interface StagePointer {
  x: number;
  y: number;
  button: number;
  shift: boolean;
  ctrl: boolean;
  /** Alt was held (copies when moving selected pixels). */
  alt?: boolean;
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
  /** Counts the times a rebuilt scene replaced the old one (the animate dock re-applies its pose and onion skins). */
  readonly swaps = signal(0);
  readonly hover = signal<Rect | null>(null);
  /** The marching ants offset, in device pixels. */
  readonly phase = signal(0);
  /** Why the stage cannot show the file, or an empty string. */
  readonly problem = signal("");
  private drag: Drag | null = null;
  private pending = false;
  private inflight: Promise<boolean> | null = null;
  private offDoc: (() => void) | null = null;
  /** Painting: strokes, the pixel selection and the keyboard cursor. It loads the first time a paint tool is chosen (`loadPaint`). */
  paint: PaintController | null = null;
  private paintKeys: PaintKeys | null = null;
  private paintLoading: Promise<void> | null = null;
  /** A paint press (and the moves and release that followed it) that arrived while the painting code was loading; replayed once it is. */
  private pendingPress: PendingPress | null = null;

  constructor(
    private readonly editor: Editor,
    private readonly deps: ControllerDeps,
  ) {
    this.host = this.makeHost();
  }

  /**
   * Loads the painting code (the controller, the gestures, the keyboard painter) and makes the paint controller. It is not in the
   * editor's first load: choosing a paint tool starts it, and it is cheap after that. Resolves when painting is ready.
   */
  loadPaint(): Promise<void> {
    this.paintLoading ??= import("../paint/paint-core").then((m) => {
      // The host can be replaced when the controller restarts, so the paint controller reads `this.host` on every call.
      const paintHost: PaintHost = {
        hitsAt: (ax, ay) => this.host.paintHitsAt(ax, ay),
        charIndexOf: (sprite) => this.host.charIndexOf(sprite),
        sinkOf: (sprite, frame) => this.host.atlasSinkOf(sprite, frame),
        redraw: () => this.host.redraw(),
        select: (id) => {
          const item = this.itemFor(id);
          const sel = this.editor.project.peek().selection;
          if (item !== null && !(sel.items.peek().length === 1 && sel.has(item))) sel.set([item]);
        },
      };
      const paint = new m.PaintController(this.editor, paintHost, this.deps.schedule);
      this.paintKeys = new m.PaintKeys(paint, {
        cursor: this.editor.paint.cursor,
        size: () => this.model.artboard.peek(),
        start: () => {
          const ids = this.selectedIds();
          const r = ids.length === 1 ? this.host.rectOf(ids[0]!) : null;
          const a = this.model.artboard.peek();
          return r !== null ? { x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) } : { x: a.w >> 1, y: a.h >> 1 };
        },
        source: (p) => paint.sourceAt(p),
        enabled: () => this.editor.play.state.peek() === "stopped",
      });
      this.paint = paint;
      this.bump();
    });
    return this.paintLoading;
  }

  /**
   * True while a paint tool is the active tool (the stage is then for pixels, not nodes), loaded or not. The editor only lets a
   * paint tool be chosen in a drawing tab or in Quick edit; while Quick edit is open the stage stays a select surface.
   */
  private get painting(): boolean {
    return this.editor.tool.peek() !== "select" && this.editor.quickEdit.peek() === null;
  }
  private stopped = false;

  private makeHost(): StageHost {
    const host = new StageHost(this.deps);
    host.onFrame = (r) => {
      this.editor.stats.value = { ...this.editor.stats.peek(), ms: r.ms, entities: r.entities, backend: r.backend, scale: r.scale };
      this.bump();
    };
    host.onVisionRebuild = () => this.rebuildLater();
    host.onSwap = () => {
      this.swaps.value = this.swaps.peek() + 1;
      const s = host.size();
      this.model.setArtboard(s.w, s.h);
      this.refreshAsset();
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
    const offVision = effect(() => {
      this.host.setVision(this.model.vision.value);
    });
    const offSel = effect(() => {
      void this.editor.project.value.selection.items.value;
      // A paint tool needs the painting code: load it now, so it is there when the pointer is.
      if (this.editor.tool.value !== "select") void this.loadPaint();
      this.refreshAsset();
      this.bump();
    });
    return () => {
      offCmd();
      offFx();
      offDoc();
      offPreset();
      offVision();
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
    else {
      this.refreshAsset();
      this.bump();
    }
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
    const found = ids.flatMap((id) => {
      const n = findIn(rootsOf(o), id);
      return n === null ? [] : [n];
    });
    return this.poseBase === null ? found : this.poseBase(found);
  }

  /**
   * Set by the animate dock while auto-key is on: replaces the nodes a move or nudge starts from with copies that sit where the
   * scene shows them now (the animated position at the playhead), so a drag moves the node from what the user sees.
   */
  poseBase: ((nodes: SceneNode[]) => SceneNode[]) | null = null;

  /** Redraws the overlay (selection outlines follow nodes that a preview moves). */
  refresh(): void {
    this.bump();
  }

  /**
   * Leaves the timeline pose: the scene is rebuilt from the document, so every node shows its own values again (the rest pose).
   * The rebuild happens at most once per frame, like every other.
   */
  restorePose(): void {
    this.host.clearScrub();
    this.rebuildLater();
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
    if (p.button !== 0 && !(p.button === 2 && this.painting)) return;
    if (playing) return;
    if (this.painting) {
      this.paintDown(p);
      return;
    }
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
    if (this.painting && this.drag === null) {
      // The pixel cursor follows the pointer; a running stroke gets every sample (the pointer's coalesced events come one by one).
      if (inside) {
        const c = this.editor.paint.cursor.peek();
        if (c === null || c.x !== art.x || c.y !== art.y) {
          this.editor.paint.cursor.value = art;
          this.bump();
        }
      }
      if (this.paint !== null && this.paint.running) this.paint.move([art]);
      else if (this.pendingPress !== null && !this.pendingPress.released) this.pendingPress.moves.push(art);
      return;
    }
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
    if (this.paint !== null && this.paint.running) this.paint.end();
    if (this.pendingPress !== null) this.pendingPress.released = true;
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
    return this.drag !== null || (this.paint !== null && this.paint.running) || (this.pendingPress !== null && !this.pendingPress.released);
  }

  /**
   * A press with a paint tool: paints the topmost paintable node under the pointer (selecting it), or says there is nothing to paint.
   * While the painting code is still loading the press is kept (with the moves and the release that follow) and replayed when it is
   * ready, so a press right after choosing a tool is not lost.
   */
  private paintDown(p: StagePointer): void {
    const art = cssToArt(this.view, p.x, p.y);
    const opts = { button: p.button, shift: p.shift, alt: p.alt === true };
    if (this.paint === null) {
      this.pendingPress = { art, ...opts, moves: [], released: false };
      void this.loadPaint().then(() => this.replayPress());
      return;
    }
    this.pressAt(this.paint, art, opts);
  }

  private pressAt(paint: PaintController, art: { x: number; y: number }, opts: { button: number; shift: boolean; alt: boolean }): void {
    const src = paint.sourceAt(art);
    if (src === null) {
      if (this.editor.tool.peek() === "marquee") this.editor.paint.selection.value = null;
      else announce("Nothing paintable here. Paint works on sprites, nine-slices and progress fills.");
      return;
    }
    this.editor.paint.cursor.value = art;
    paint.begin(src, art, opts);
  }

  /** Plays back the press that waited for the painting code: the press, every pixel the pointer crossed, and the release. */
  private replayPress(): void {
    const pending = this.pendingPress;
    this.pendingPress = null;
    const paint = this.paint;
    if (pending === null || paint === null) return;
    // The world moved on while the code loaded: another tool, or the scene is playing. Then the press is no longer a paint press.
    if (!this.painting || this.editor.play.state.peek() !== "stopped") return;
    this.pressAt(paint, pending.art, pending);
    if (paint.running && pending.moves.length > 0) paint.move(pending.moves);
    if (pending.released && paint.running) paint.end();
  }
  /**
   * Keys while a paint tool is active: arrows move the pixel cursor, Space paints, Enter confirms a selection. Returns true when the
   * key was used (then the caller stops it, so Space does not also toggle play).
   */
  paintKeyDown(e: PaintKey): boolean {
    return this.paintKeys !== null && this.paintKeys.keyDown(e);
  }

  /** Releasing Space ends the gesture it started. */
  paintKeyUp(e: PaintKey): boolean {
    return this.paintKeys !== null && this.paintKeys.keyUp(e);
  }

  /** Ctrl+wheel zoom around the pointer; returns true when the wheel was used for zooming. */
  wheel(p: StagePointer, deltaY: number, ctrl: boolean): boolean {
    if (!ctrl || deltaY === 0) return false;
    this.model.zoomStep(deltaY < 0 ? 1 : -1, { x: p.x, y: p.y });
    return true;
  }

  /** Arrow keys nudge the selection by one pixel (eight with Shift). Returns true when the key was used. */
  key(e: { key: string; shiftKey: boolean }): boolean {
    if (this.painting) return false;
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
    return { view, w: a.w, h: a.h, selection: this.selectedRects(), handlesFor: ht === null ? null : ht.rect, hover: this.hover.peek(), grid: this.model.grid.peek(), colliders, phase: this.phase.peek(), pixel: this.pixelRect(), marquee: this.marqueeRect(), onion: this.editor.animate.ghosts.peek() };
  }

  /** The pixel under the pointer or the keyboard cursor, while a paint tool is active (and inside the artboard). */
  private pixelRect(): Rect | null {
    if (!this.painting || this.editor.play.state.peek() !== "stopped") return null;
    const c = this.editor.paint.cursor.peek();
    const a = this.model.artboard.peek();
    return c === null || c.x < 0 || c.y < 0 || c.x >= a.w || c.y >= a.h ? null : { x: c.x, y: c.y, w: 1, h: 1 };
  }

  /**
   * The pixel selection on the stage. Only a sprite is drawn 1:1, so only there does a rectangle of sprite pixels have a place on
   * the artboard; for a nine-slice or a progress fill the source editor shows it.
   */
  private marqueeRect(): Rect | null {
    const sel = this.editor.paint.selection.peek();
    const asset = this.editor.paint.asset.peek();
    if (sel === null || asset === null || asset.kind !== "sprite" || asset.sprite !== sel.sprite) return null;
    const r = this.host.rectOf(asset.node);
    return r === null ? null : { x: r.x + sel.rect.x, y: r.y + sel.rect.y, w: sel.rect.w, h: sel.rect.h };
  }

  /**
   * Works out which asset the source editor shows: the sprite of the single selected node, as the stage displays it now (a state
   * machine may have swapped a progress fill's sprite). Called when the selection, the tool, the scene or the document changes.
   */
  refreshAsset(): void {
    // A drawing tab or Quick edit chose the asset itself.
    if (this.editor.view.peek() === "draw" || this.editor.quickEdit.peek() !== null) return;
    const ids = this.selectedIds();
    const next = ids.length === 1 ? this.host.assetOf(ids[0]!) : null;
    const cur = this.editor.paint.asset.peek();
    const same = cur === next || (cur !== null && next !== null && cur.node === next.node && cur.kind === next.kind && cur.sprite === next.sprite && cur.frame === next.frame && cur.frameCount === next.frameCount && cur.w === next.w && cur.h === next.h && cur.rule === next.rule);
    if (!same) this.editor.paint.asset.value = next;
  }

  /** Advances the marching ants by one frame step. Call from a timer, never when the user prefers reduced motion. */
  stepAnts(): void {
    batch(() => {
      this.phase.value = (this.phase.peek() + 2) % 8;
      this.bump();
    });
  }
}
