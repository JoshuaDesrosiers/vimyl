/**
 * Scene graph nodes.
 *
 * A `SceneNode` is a thin handle. Position, size, progress value, frame and flags live in
 * typed arrays on the {@link Scene} (struct of arrays, indexed by `slot`), so the hot loops
 * of physics, bindings and rendering touch contiguous memory. The handle exposes them as
 * ordinary properties.
 */
import type { NodeType } from "@griddle/lang";
import { clearArray } from "./arrays";
import type { Binding } from "./binding";
import type { Component, ComponentClass } from "./component";
import { RequireError } from "./component";
import type { Scene } from "./scene";
import type { Ctor } from "./types";

/** Bits of the per-node flag byte. */
export const NF = {
  visible: 1,
  activeSelf: 2,
  activeInHierarchy: 4,
  /** Something the renderer draws changed since it last cleared this bit. */
  dirty: 8,
  destroying: 16,
} as const;

/** Blend modes by index (`scene.pblend`); `.grd` writes them as `blend=add`. */
export const BLEND_NAMES: readonly string[] = ["normal", "add", "multiply", "screen"];

/** Values a node resets to when a pooled prefab instance is reused. */
export interface NodeTemplate {
  x: number;
  y: number;
  w: number;
  h: number;
  value: number;
  frame: number;
  visible: boolean;
  sprite: string;
  text: string;
  fill: string;
  color: string;
  align: string;
  font: string;
  fontSize: number;
  opacity: number;
  blend: number;
}

/** Receives prefab instances when they are destroyed. Returns `true` when it kept the node for reuse. */
export interface NodeOwner {
  release(node: SceneNode): boolean;
}

/**
 * A node of the scene graph.
 *
 * @example
 * const ghost = scene.find("ghost");
 * ghost.x += 2;
 * ghost.get(HitFlash)?.play();
 */
export class SceneNode {
  /** Index into the scene's typed arrays. Stable for the node's whole life, including while pooled. */
  readonly slot: number;
  readonly scene: Scene;
  readonly id: string;
  readonly type: NodeType;
  parent: SceneNode | null = null;
  readonly children: SceneNode[] = [];
  /** Components in execution order. Treat as read-only; use `addComponent` and `removeComponent`. */
  readonly components: Component[] = [];

  /** @internal Prefab this node is the root of, or null. */
  owner: NodeOwner | null = null;
  /** @internal Reset values for pooled reuse. */
  template: NodeTemplate | null = null;
  /** @internal True once the node is live in the scene. Components added later awake immediately. Builders clear it until the whole tree exists. */
  built = true;
  /** @internal True while the node sits in its prefab's pool. */
  pooled = false;
  /** @internal Bindings that write to this node. */
  bound: Binding[] | null = null;
  /** @internal Set when a part of a pooled instance was destroyed on its own, so it is not reused. */
  broken = false;

  private _sprite = "";
  private _text = "";
  private _fill = "";
  private _color = "";
  private _align = "";
  private _font = "";
  private _fontSize = 1;
  /** Clips its descendants to its box when drawn (`.grd` `clip`): a clipping mask. */
  clip = false;
  /** Sized by its text children plus `padX`/`padY` (`.grd` `size fit pad=X,Y`); the renderer's layout writes width and height. */
  fit = false;
  padX = 0;
  padY = 0;

  constructor(scene: Scene, slot: number, type: NodeType, id: string) {
    this.scene = scene;
    this.slot = slot;
    this.type = type;
    this.id = id;
  }

  /** Local x in px. Rendering rounds it to a whole pixel. */
  get x(): number {
    return this.scene.px[this.slot]!;
  }
  set x(v: number) {
    this.scene.px[this.slot] = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Local y in px. */
  get y(): number {
    return this.scene.py[this.slot]!;
  }
  set y(v: number) {
    this.scene.py[this.slot] = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Width in px (rect, nine-slice; the artboard width for the camera). */
  get width(): number {
    return this.scene.pw[this.slot]!;
  }
  set width(v: number) {
    this.scene.pw[this.slot] = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Height in px. */
  get height(): number {
    return this.scene.ph[this.slot]!;
  }
  set height(v: number) {
    this.scene.ph[this.slot] = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Progress fill from 0 to 1 (progress nodes). */
  get value(): number {
    return this.scene.pvalue[this.slot]!;
  }
  set value(v: number) {
    this.scene.pvalue[this.slot] = v < 0 ? 0 : v > 1 ? 1 : v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Sprite frame index. */
  get frame(): number {
    return this.scene.pframe[this.slot]!;
  }
  set frame(v: number) {
    this.scene.pframe[this.slot] = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Opacity from 0 (invisible) to 1 (opaque). Children are multiplied by their parents' opacity when drawn. */
  get opacity(): number {
    return this.scene.popacity[this.slot]!;
  }
  set opacity(v: number) {
    this.scene.popacity[this.slot] = v > 0 ? (v < 1 ? v : 1) : 0;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Blend mode name: `normal`, `add`, `multiply` or `screen`. Unknown names draw as `normal`. */
  get blend(): string {
    return BLEND_NAMES[this.scene.pblend[this.slot]!]!;
  }
  set blend(v: string) {
    const i = BLEND_NAMES.indexOf(v);
    this.scene.pblend[this.slot] = i < 0 ? 0 : i;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Whether the node is drawn. Unlike `active`, an invisible node still runs its components. */
  get visible(): boolean {
    return (this.scene.flags[this.slot]! & NF.visible) !== 0;
  }
  set visible(v: boolean) {
    const f = this.scene.flags;
    f[this.slot] = v ? f[this.slot]! | NF.visible | NF.dirty : (f[this.slot]! & ~NF.visible) | NF.dirty;
  }

  /** Name of the sprite drawn by sprite, nine-slice and progress nodes. */
  get sprite(): string {
    return this._sprite;
  }
  set sprite(v: string) {
    if (v === this._sprite) return;
    this._sprite = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Text of a text node. */
  get text(): string {
    return this._text;
  }
  set text(v: string) {
    if (v === this._text) return;
    this._text = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Palette char of a rect's fill. */
  get fill(): string {
    return this._fill;
  }
  set fill(v: string) {
    if (v === this._fill) return;
    this._fill = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Palette char of a text node's color. */
  get color(): string {
    return this._color;
  }
  set color(v: string) {
    if (v === this._color) return;
    this._color = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Text alignment name. */
  get align(): string {
    return this._align;
  }
  set align(v: string) {
    if (v === this._align) return;
    this._align = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }

  /** Name of a text node's bitmap font (`""` is the built-in one). */
  get font(): string {
    return this._font;
  }
  set font(v: string) {
    if (v === this._font) return;
    this._font = v;
    this.scene.flags[this.slot]! |= NF.dirty;
  }
  /** Whole-number glyph scale of a text node, 1 to 8. */
  get fontSize(): number {
    return this._fontSize;
  }
  set fontSize(v: number) {
    const s = v >= 8 ? 8 : v >= 1 ? v | 0 : 1;
    if (s === this._fontSize) return;
    this._fontSize = s;
    this.scene.flags[this.slot]! |= NF.dirty;
  }

  /** Position in scene space (parents added up). */
  get worldX(): number {
    let x = this.scene.px[this.slot]!;
    for (let p = this.parent; p !== null; p = p.parent) x += this.scene.px[p.slot]!;
    return x;
  }
  /** Position in scene space (parents added up). */
  get worldY(): number {
    let y = this.scene.py[this.slot]!;
    for (let p = this.parent; p !== null; p = p.parent) y += this.scene.py[p.slot]!;
    return y;
  }

  /** The node's own active switch. An inactive node and its children run no components. */
  get active(): boolean {
    return (this.scene.flags[this.slot]! & NF.activeSelf) !== 0;
  }
  set active(v: boolean) {
    this.scene.setNodeActive(this, v);
  }
  /** Active itself and under active parents. */
  get activeInHierarchy(): boolean {
    return (this.scene.flags[this.slot]! & NF.activeInHierarchy) !== 0;
  }
  /** True after `destroy()` was called, until the end-of-frame flush removes the node. */
  get destroying(): boolean {
    return (this.scene.flags[this.slot]! & NF.destroying) !== 0;
  }

  /**
   * First component of the given type (subclasses count), or `null`.
   *
   * @example
   * const player = hit.node.get(PlayerController);
   */
  get<T extends Component>(type: Ctor<T>): T | null {
    const list = this.components;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (c instanceof type) return c;
    }
    return null;
  }

  /**
   * All components of the given type, in order. Pass `out` to reuse an array in hot code;
   * it is cleared first.
   *
   * @example
   * const all = node.getAll(BoxCollider);
   */
  getAll<T extends Component>(type: Ctor<T>, out: T[] = []): T[] {
    clearArray(out);
    const list = this.components;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (c instanceof type) out.push(c);
    }
    return out;
  }

  /**
   * Like `get`, but throws a `RequireError` carrying a `core/missing-component` diagnostic.
   * Inside a lifecycle hook the scene catches it, reports the diagnostic and disables the
   * requesting component.
   *
   * @example
   * const body = node.require(RigidBody);
   */
  require<T extends Component>(type: Ctor<T>, requester?: Component): T {
    const found = this.get(type);
    if (found !== null) return found;
    throw new RequireError(this.scene.missingComponent(this, type, requester), `missing component on ${this.id}`);
  }

  /**
   * Adds a component and returns it, or `null` when the class is `unique` and already present.
   * Field values come from the class defaults, overridden by `values` (live values by key).
   *
   * @example
   * node.addComponent(HitFlash, { frames: 6 });
   */
  addComponent<T extends Component>(type: ComponentClass<T>, values?: Readonly<Record<string, unknown>>): T | null {
    return this.scene.addComponent(this, type, values);
  }

  /**
   * Removes a component: `onDisable` and `onDestroy` run, then it is gone.
   *
   * @example
   * node.removeComponent(node.get(Lifetime)!);
   */
  removeComponent(c: Component): void {
    this.scene.removeComponent(c);
  }

  /**
   * Destroys the node and its children at the end of the frame. Prefab instances return to
   * their pool.
   *
   * @example
   * this.node.destroy();
   */
  destroy(): void {
    this.scene.queueDestroy(this);
  }

  /**
   * Finds a node by id among this node's descendants (depth first), or `null`.
   *
   * @example
   * const fill = bar.find("hp_fill");
   */
  find(id: string): SceneNode | null {
    const kids = this.children;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i]!;
      if (k.id === id) return k;
      const deep = k.find(id);
      if (deep !== null) return deep;
    }
    return null;
  }

  /** @internal Copies the resettable state. */
  snapshot(): NodeTemplate {
    return {
      x: this.x,
      y: this.y,
      w: this.width,
      h: this.height,
      value: this.value,
      frame: this.frame,
      visible: this.visible,
      sprite: this._sprite,
      text: this._text,
      fill: this._fill,
      color: this._color,
      align: this._align,
      font: this._font,
      fontSize: this._fontSize,
      opacity: this.scene.popacity[this.slot]!,
      blend: this.scene.pblend[this.slot]!,
    };
  }

  /** @internal Restores state from a snapshot without allocating. */
  restore(t: NodeTemplate): void {
    // Straight into the scene's typed arrays: the numbers never pass through a call, so none is boxed
    // (a number passed to a setter that is not inlined costs a heap number, and this runs on every spawn).
    const s = this.scene;
    const i = this.slot;
    s.px[i] = t.x;
    s.py[i] = t.y;
    s.pw[i] = t.w;
    s.ph[i] = t.h;
    s.pvalue[i] = t.value;
    s.pframe[i] = t.frame;
    s.popacity[i] = t.opacity;
    s.pblend[i] = t.blend;
    const f = s.flags;
    f[i] = (t.visible ? f[i]! | NF.visible : f[i]! & ~NF.visible) | NF.dirty;
    this.sprite = t.sprite;
    this.text = t.text;
    this.fill = t.fill;
    this.color = t.color;
    this.align = t.align;
    this.font = t.font;
    this.fontSize = t.fontSize;
  }
}
