/**
 * The stage's runtime: the real `@griddle/runtime` player (WebGL2, or Canvas2D when it is not there) running the paused
 * artboard. The stage never has a renderer of its own. A rebuild mounts a new player on a fresh surface and swaps it in when
 * it is ready, so the picture never goes blank; edits that can be patched in place are applied to the live scene instead.
 */
import { NodeRects } from "@griddle/a11y";
import { print, type Diagnostic, type FileNode } from "@griddle/lang";
import { tryMount, type MountOptions, type MountResult, type Player } from "@griddle/runtime";
import { presetFor } from "../inspector/node-props";
import { walk, findOwner, rootsOf } from "../model/tree";
import { applyPatches, type LivePatch } from "./patches";
import { PREVIEW_ROOT, type StageSource } from "./stage-file";
import type { Box, Rect } from "./tools";

/** What the stage host needs from the page. Tests replace it with fakes. */
export interface StageDeps {
  /** Makes an empty surface (an element that fills the board) for the next player and returns it. */
  createSurface(): HTMLElement;
  /** Puts the surface in the page, below the overlay. */
  attach(surface: HTMLElement): void;
  /** Removes a surface from the page. */
  detach(surface: HTMLElement): void;
  /** Extra options for the runtime (a test passes its fake host here). */
  mountOptions?: MountOptions;
  /** The mount function, so a test can count calls. */
  mount?: (target: HTMLElement, input: string, options: MountOptions) => Promise<MountResult>;
}

/** The numbers the stage reports for the status bar and inspector. */
export interface StageReport {
  ms: number;
  entities: number;
  backend: string;
  scale: number;
}

/**
 * The runtime on the stage.
 *
 * @example
 * const host = new StageHost(deps);
 * await host.rebuild(source, null);
 * host.apply([{ k: "pos", id: "ghost", x: 12, y: 42 }]);
 */
export class StageHost {
  private surface: HTMLElement | null = null;
  private current: Player | null = null;
  private rects: NodeRects | null = null;
  private source: StageSource | null = null;
  private generation = 0;
  private readonly scratch = new Int32Array(4);
  private disposed = false;

  /** Diagnostics of the last mount. */
  diagnostics: readonly Diagnostic[] = [];
  /** Called after a new player replaced the old one (the overlay then re-reads node rectangles). */
  onSwap: (() => void) | null = null;
  /** Called after every draw with the frame's numbers. */
  onFrame: ((r: StageReport) => void) | null = null;

  constructor(private readonly deps: StageDeps) {}

  /** The live player, or `null` before the first mount finished. */
  get player(): Player | null {
    return this.current;
  }

  /** What is mounted. */
  get mounted(): StageSource | null {
    return this.source;
  }

  /**
   * Mounts `src` on a fresh surface and swaps it in. A newer `rebuild` call that starts before this one finishes wins: the
   * older result is thrown away. Resolves true when this call's player is the one on stage.
   */
  async rebuild(src: StageSource, preset: string | null): Promise<boolean> {
    const gen = ++this.generation;
    const surface = this.deps.createSurface();
    this.deps.attach(surface);
    const mount = this.deps.mount ?? ((t: HTMLElement, i: string, o: MountOptions) => tryMount(t, i, o));
    const text = print(src.file);
    const r = await mount(surface, text, { autoplay: false, a11y: false, input: false, fit: "integer", dev: true, artboard: src.artboard, ...this.deps.mountOptions });
    if (this.disposed || gen !== this.generation) {
      if (r.ok) r.player.destroy();
      this.deps.detach(surface);
      return false;
    }
    this.diagnostics = r.diagnostics;
    if (!r.ok) {
      this.deps.detach(surface);
      return false;
    }
    const old = this.current;
    const oldSurface = this.surface;
    this.current = r.player;
    this.surface = surface;
    this.source = src;
    this.rects = new NodeRects(r.player.scene, r.player.assets);
    old?.destroy();
    if (oldSurface !== null) this.deps.detach(oldSurface);
    this.applyPreset(preset, src.file);
    this.report(0);
    this.onSwap?.();
    return true;
  }

  /** Applies patches to the live scene and redraws. Returns false when the scene must be rebuilt instead. */
  apply(patches: readonly LivePatch[]): boolean {
    const p = this.current;
    if (p === null) return false;
    if (patches.length === 0) return true;
    if (!applyPatches(p.scene, patches)) return false;
    this.redraw();
    return true;
  }

  /** Draws the scene again (a patch, a preset or a resize) and reports the frame's cost. */
  redraw(): void {
    const p = this.current;
    if (p === null) return;
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    p.redraw();
    this.report((typeof performance !== "undefined" ? performance.now() : 0) - t0);
  }

  private report(ms: number): void {
    const p = this.current;
    if (p === null) return;
    let entities = 0;
    for (const n of p.scene.nodes) if (n !== null) entities++;
    this.onFrame?.({ ms, entities, backend: p.kind, scale: p.scale });
  }

  /** Swaps the palette for a preset (`null` or `artboard` restores the file's own colors), then redraws. */
  applyPreset(name: string | null, file: FileNode | null = this.source?.file ?? null): void {
    const p = this.current;
    if (p === null) return;
    const preset = name === null || name === "artboard" || file === null ? null : presetFor(file, name);
    if (preset === null) p.assets.resetPalettes(p.backend);
    else p.assets.applyPreset(p.backend, preset);
    this.redraw();
  }

  /** The rectangle of a node in artboard pixels (the camera's scroll applied), or `null` when it has no area. */
  rectOf(id: string): Rect | null {
    const p = this.current;
    if (p === null || this.rects === null) return null;
    const n = p.scene.find(id);
    if (n === null || !this.rects.rectOf(n, this.scratch)) return null;
    return { x: this.scratch[0]!, y: this.scratch[1]!, w: this.scratch[2]!, h: this.scratch[3]! };
  }

  /** The boxes of the nodes of the stage's artboard, in drawing order, for hit-testing. */
  boxes(): Box[] {
    const src = this.source;
    if (src === null || this.current === null) return [];
    const o = findOwner(src.file, src.artboard);
    if (o === null) return [];
    const out: Box[] = [];
    walk(rootsOf(o), (n) => {
      // The camera has the artboard's size but is not something to click on the stage.
      if (n.nodeType === "camera") return;
      const r = this.rectOf(n.id);
      if (r !== null) out.push({ id: n.id, ...r });
    });
    return out;
  }

  /** Maps an id on the stage to an id in the document: the prefab preview's root stands for the prefab itself. */
  isPrefabRoot(id: string): boolean {
    return this.source?.rootId !== null && id === PREVIEW_ROOT;
  }

  /** The artboard size in artboard pixels. */
  size(): { w: number; h: number } {
    const s = this.current?.scene;
    return s === undefined ? { w: 0, h: 0 } : { w: s.width, h: s.height };
  }

  dispose(): void {
    this.disposed = true;
    this.generation++;
    this.current?.destroy();
    if (this.surface !== null) this.deps.detach(this.surface);
    this.current = null;
    this.surface = null;
    this.rects = null;
  }
}
