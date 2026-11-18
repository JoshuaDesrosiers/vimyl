/**
 * The stage's runtime: the real `@griddle/runtime` player (WebGL2, or Canvas2D when it is not there) running the paused
 * artboard. The stage never has a renderer of its own. A rebuild mounts a new player on a fresh surface and swaps it in when
 * it is ready, so the picture never goes blank; edits that can be patched in place are applied to the live scene instead.
 */
import { NodeRects } from "@griddle/a11y";
import { NF, scrubTimeline } from "@griddle/core";
import { print, type Diagnostic, type FileNode } from "@griddle/lang";
import { createBackend, frameOf, paintTarget, type BackendChoice, type PaintSurface } from "@griddle/render";
import { tryMount, type BackendHooks, type MountOptions, type MountResult, type Player } from "@griddle/runtime";
import { presetFor } from "../inspector/node-props";
import type { PixelChange } from "../model/ops";
import type { VisionBackend } from "../paint/colorblind";
import type { VisionMode } from "../paint/vision";
import { walk, findOwner, rootsOf } from "../model/tree";
import { CharIndex } from "../paint/pixels";
import type { PaintAsset } from "../paint/paint-state";
import type { AtlasSink } from "../paint/stroke";
import { applyPatches, type LivePatch } from "./patches";
import { PREVIEW_ROOT, type StageSource } from "./stage-file";
import type { OnionGhost } from "./overlay";
import type { Box, Rect } from "./tools";

/** A node the renderer draws: visible and active. */
const SHOWN = NF.visible | NF.activeInHierarchy;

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
  private charIndexes = new Map<number, CharIndex>();
  private vision: VisionMode = "none";
  private visionBackend: VisionBackend | null = null;
  /** The timeline pose the animate dock shows (timeline and frame), re-applied after every redraw and rebuild; `null` outside it. */
  private scrubbed: { name: string; frame: number } | null = null;

  /** Diagnostics of the last mount. */
  diagnostics: readonly Diagnostic[] = [];
  /** Called after a new player replaced the old one (the overlay then re-reads node rectangles). */
  onSwap: (() => void) | null = null;
  /** Called when a mode is chosen on a stage whose backend has no preview wrapper yet: a rebuild installs it. */
  onVisionRebuild: (() => void) | null = null;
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
    // The colorblind preview wraps whatever backend the player asks for (the page's, or a test's fake). Its code loads only when a mode is on.
    const sim = this.vision === "none" ? null : await import("../paint/colorblind");
    const given = this.deps.mountOptions?.host;
    const make = given?.createBackend ?? ((canvas: HTMLCanvasElement, choice: BackendChoice, hooks: BackendHooks) => createBackend(canvas, { backend: choice, ...hooks }));
    const host = {
      ...given,
      createBackend: (canvas: HTMLCanvasElement, choice: BackendChoice, hooks: BackendHooks) => {
        const inner = make(canvas, choice, hooks);
        return sim === null ? inner : new sim.VisionBackend(inner, this.vision);
      },
    };
    const r = await mount(surface, text, { autoplay: false, a11y: false, input: false, fit: "integer", dev: true, artboard: src.artboard, ...this.deps.mountOptions, host });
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
    // The stage edits one artboard: a `goto` state or a script must not switch it away (only Play does).
    r.player.scene.onSwitch = null;
    // The stage shows the artboard at its declared size so the overlay and the board line up; `fit` applies when it runs.
    if (r.player.scene.fitPad >= 0) {
      r.player.scene.fitPad = -1;
      r.player.scene.camera.width = r.player.scene.width;
      r.player.scene.camera.height = r.player.scene.height;
      r.player.redraw();
    }
    this.surface = surface;
    this.source = src;
    this.visionBackend = sim !== null && r.player.backend instanceof sim.VisionBackend ? r.player.backend : null;
    this.charIndexes = new Map();
    this.rects = new NodeRects(r.player.scene, r.player.assets);
    old?.destroy();
    if (oldSurface !== null) this.deps.detach(oldSurface);
    this.applyPreset(preset, src.file);
    if (this.scrubbed !== null) this.scrub(this.scrubbed.name, this.scrubbed.frame);
    this.report(0);
    this.onSwap?.();
    return true;
  }

  /** Previews a color vision deficiency (or `none`) on the stage: the backend runs one more post pass before the upscale. Never saved. */
  setVision(mode: VisionMode): void {
    if (mode === this.vision) return;
    this.vision = mode;
    if (this.visionBackend !== null) {
      this.visionBackend.mode = mode;
      this.redraw();
    } else if (mode !== "none") this.onVisionRebuild?.();
  }

  /** Applies patches to the live scene and redraws. Returns false when the scene must be rebuilt instead. */
  apply(patches: readonly LivePatch[]): boolean {
    const p = this.current;
    if (p === null) return false;
    if (patches.length === 0) return true;
    if (!applyPatches(p.scene, patches, (sprite, frame, changes) => this.paintPixels(sprite, frame, changes))) return false;
    this.redraw();
    return true;
  }

  /** Draws the scene again (a patch, a preset or a resize) and reports the frame's cost. While a timeline pose is shown the pose stays. */
  redraw(): void {
    const p = this.current;
    if (p === null) return;
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const s = this.scrubbed;
    if (s !== null && p.scene.timelines.has(s.name)) {
      // Evaluate machines and bindings (an edit may have changed them), then lay the pose over the result.
      p.scene.refresh();
      scrubTimeline(p.scene, s.name, s.frame);
      p.present();
    } else p.redraw();
    this.report((typeof performance !== "undefined" ? performance.now() : 0) - t0);
  }

  /**
   * Shows timeline `name` at `frame` on the paused scene (the animate dock's playhead): every track writes the value it holds there,
   * then the scene is drawn without evaluating machines, which would overwrite the pose. The pose is kept across redraws and
   * rebuilds until {@link clearScrub}. Returns false when the scene has no such timeline.
   *
   * @example
   * host.scrub("idle_float", 4);
   */
  scrub(name: string, frame: number): boolean {
    const p = this.current;
    if (p === null) return false;
    if (!p.scene.timelines.has(name)) {
      this.scrubbed = null;
      return false;
    }
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    this.scrubbed = { name, frame };
    scrubTimeline(p.scene, name, frame);
    p.present();
    this.report((typeof performance !== "undefined" ? performance.now() : 0) - t0);
    return true;
  }

  /** Stops keeping a timeline pose. The scene still shows it until it is rebuilt (the stage controller does that). */
  clearScrub(): void {
    this.scrubbed = null;
  }

  /** The timeline pose being kept, or `null`. */
  get pose(): { name: string; frame: number } | null {
    return this.scrubbed;
  }

  /**
   * What node `id` looks like at each of `frames` of timeline `name`, for onion skins: its rectangle and, for a sprite, which pixels
   * are opaque. Nothing is drawn; the scene ends in the pose of `restore` (the playhead). A hidden node, or one that is not in the
   * scene, gives `null` for that frame.
   *
   * @example
   * const ghosts = host.ghostsAt("idle_float", [2, 3], "ghost", 4);
   */
  ghostsAt(name: string, frames: readonly number[], id: string, restore: number): (OnionGhost | null)[] {
    const p = this.current;
    const out: (OnionGhost | null)[] = [];
    if (p === null || this.rects === null || !p.scene.timelines.has(name)) return frames.map(() => null);
    const scene = p.scene;
    const n = scene.find(id);
    for (const f of frames) {
      if (n === null) {
        out.push(null);
        continue;
      }
      scrubTimeline(scene, name, f);
      let shown = !n.pooled;
      for (let a: typeof n | null = n; shown && a !== null && a !== scene.root; a = a.parent) shown = (scene.flags[a.slot]! & SHOWN) === SHOWN;
      if (!shown || !this.rects.rectOf(n, this.scratch)) {
        out.push(null);
        continue;
      }
      const rect = { x: this.scratch[0]!, y: this.scratch[1]!, w: this.scratch[2]!, h: this.scratch[3]! };
      let mask: Uint8Array | null = null;
      const s = n.type === "sprite" ? p.assets.sprite(n.sprite) : undefined;
      if (s !== undefined && s.w === rect.w && s.h === rect.h) {
        const fr = frameOf(n.frame, s.frameCount);
        const ox = s.frames[fr * 2]!;
        const oy = s.frames[fr * 2 + 1]!;
        mask = new Uint8Array(s.w * s.h);
        for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) mask[y * s.w + x] = p.assets.atlas.get(ox + x, oy + y) !== 0 ? 1 : 0;
      }
      out.push({ rect, mask, offset: f - restore });
    }
    scrubTimeline(scene, name, restore);
    return out;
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

  // ------------------------------------------------------------------ painting

  /**
   * What the node `id` draws right now, as the paint mapping needs it: the sprite it shows at this moment (a state machine may
   * have swapped it), the frame, and where it is drawn. `null` for nodes that are not paintable (rect, text, group, camera), nodes
   * that are hidden, and sprites that are not in the assets.
   */
  surfaceOf(id: string): PaintSurface | null {
    const p = this.current;
    if (p === null || this.rects === null) return null;
    const scene = p.scene;
    const n = scene.find(id);
    if (n === null || (n.type !== "sprite" && n.type !== "nineslice" && n.type !== "progress")) return null;
    for (let a: typeof n | null = n; a !== null && a !== scene.root; a = a.parent) {
      if ((scene.flags[a.slot]! & SHOWN) !== SHOWN || a.pooled) return null;
    }
    const sprite = p.assets.sprite(n.sprite);
    if (sprite === undefined || !this.rects.rectOf(n, this.scratch)) return null;
    const x = this.scratch[0]!;
    const y = this.scratch[1]!;
    const w = this.scratch[2]!;
    const h = this.scratch[3]!;
    const base = { sprite: sprite.name, frameCount: sprite.frameCount, srcW: sprite.w, srcH: sprite.h, x, y, w, h };
    if (n.type === "sprite") return { ...base, kind: "sprite", frame: n.frame, rule: null };
    if (n.type === "nineslice") return { ...base, kind: "nineslice", frame: n.frame, rule: p.assets.nineSlices.get(n.sprite) ?? null };
    // A progress fill draws the first frame over the filled part of its track.
    return { ...base, kind: "progress", frame: 0, w: Math.round(w * n.value), rule: null };
  }

  /**
   * The asset a node shows, for the source editor: its sprite (as displayed now, so a state machine's `fill_low` counts), frame and
   * size. `null` for nodes that are not paintable. No visibility or layout needed: a hidden node's asset can still be painted.
   */
  assetOf(id: string): PaintAsset | null {
    const p = this.current;
    const n = p?.scene.find(id) ?? null;
    if (p === null || n === null || (n.type !== "sprite" && n.type !== "nineslice" && n.type !== "progress")) return null;
    const s = p.assets.sprite(n.sprite);
    if (s === undefined) return null;
    return {
      node: id,
      kind: n.type,
      sprite: s.name,
      frame: n.type === "progress" ? 0 : frameOf(n.frame, s.frameCount),
      frameCount: s.frameCount,
      w: s.w,
      h: s.h,
      rule: n.type === "nineslice" ? (p.assets.nineSlices.get(n.sprite) ?? null) : null,
    };
  }

  /** The paintable nodes under an artboard pixel, topmost first, with the texel each one shows there. */
  paintHitsAt(ax: number, ay: number): { id: string; surface: PaintSurface }[] {
    const out: { id: string; surface: PaintSurface }[] = [];
    const boxes = this.boxes();
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i]!;
      if (ax < b.x || ay < b.y || ax >= b.x + b.w || ay >= b.y + b.h) continue;
      const surface = this.surfaceOf(b.id);
      if (surface !== null && paintTarget(surface, ax, ay) !== null) out.push({ id: b.id, surface });
    }
    return out;
  }

  /** Character to atlas index for the palette a sprite draws with, or `null` when the sprite is not in the assets. */
  charIndexOf(sprite: string): CharIndex | null {
    const p = this.current;
    const s = p?.assets.sprite(sprite);
    if (p === null || s === undefined) return null;
    let c = this.charIndexes.get(s.slot);
    if (c === undefined) {
      const pal = p.assets.palettes[s.slot];
      if (pal === undefined) return null;
      c = new CharIndex(pal);
      this.charIndexes.set(s.slot, c);
    }
    return c;
  }

  /** Where a stroke on a sprite frame is written on screen: one atlas patch per flush, then the caller redraws. */
  atlasSinkOf(sprite: string, frame: number): AtlasSink | null {
    const p = this.current;
    const s = p?.assets.sprite(sprite);
    if (p === null || s === undefined || frame < 0 || frame >= s.frameCount) return null;
    const ox = s.frames[frame * 2]!;
    const oy = s.frames[frame * 2 + 1]!;
    const backend = p.backend;
    return { patch: (x, y, w, h, data) => backend.patchAtlas(ox + x, oy + y, w, h, data) };
  }

  /**
   * Writes the texels of a document change (a committed stroke, an undo or a redo) into the live atlas as one patch. The texels
   * that did not change are read back from the atlas copy, so the block can be one `texSubImage2D`. Returns false when the sprite
   * or frame is not in the scene.
   */
  paintPixels(sprite: string, frame: number, changes: readonly PixelChange[]): boolean {
    const p = this.current;
    const s = p?.assets.sprite(sprite);
    const index = this.charIndexOf(sprite);
    if (p === null || s === undefined || index === null || frame < 0 || frame >= s.frameCount) return false;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    for (const c of changes) {
      if (c.x < 0 || c.y < 0 || c.x >= s.w || c.y >= s.h) continue;
      if (c.x < x0) x0 = c.x;
      if (c.y < y0) y0 = c.y;
      if (c.x > x1) x1 = c.x;
      if (c.y > y1) y1 = c.y;
    }
    if (x1 < x0) return true;
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const ox = s.frames[frame * 2]! + x0;
    const oy = s.frames[frame * 2 + 1]! + y0;
    const atlas = p.assets.atlas;
    const block = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) block[r * w + c] = atlas.get(ox + c, oy + r);
    for (const c of changes) {
      if (c.x < 0 || c.y < 0 || c.x >= s.w || c.y >= s.h) continue;
      block[(c.y - y0) * w + (c.x - x0)] = index.of(c.ch.charCodeAt(0));
    }
    p.backend.patchAtlas(ox, oy, w, h, block);
    return true;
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
