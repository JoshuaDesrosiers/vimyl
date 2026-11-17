/**
 * TEST-ONLY helpers for the a11y tests, benchmarks and the allocation test: a fake DOM that counts writes, and a loader that
 * makes a scene with the fx and a11y components, render assets, a fake backend and `attachA11y`.
 */
import { ComponentRegistry, loadScene, type Scene } from "@griddle/core";
import { fxComponents, fxOf, type FxState } from "@griddle/fx";
import { formatDiagnostic, parse, type ArtboardNode } from "@griddle/lang";
import { RenderAssets, SceneRenderer, buildAssetsData, computeLayout, type Backend } from "@griddle/render";
import { fakeCanvas2D } from "../../render/src/test-fakes";
import { PALETTE } from "../../fx/src/test-support";
import { A11y, attachA11y, type A11yOptions } from "./a11y";
import type { CanvasLike, DocumentLike, ElementLike, EventLike, PageLike, StyleLike, VisibilityTarget } from "./dom";
import { a11yComponents } from "./register";
import type { StorageLike } from "./settings";

const STYLE_KEYS = ["position", "left", "top", "width", "height", "margin", "padding", "border", "background", "opacity", "overflow", "pointerEvents", "font", "color", "imageRendering"] as const;

class FakeStyle {
  constructor(private readonly doc: FakeDocument) {
    for (const k of STYLE_KEYS) {
      let value = "";
      Object.defineProperty(this, k, {
        get: () => value,
        set: (v: string) => {
          this.doc.writes++;
          value = v;
        },
        enumerable: true,
      });
    }
  }
}

/** An element of the fake DOM. Every mutation counts in `doc.writes`. */
export class FakeElement implements ElementLike {
  readonly style: StyleLike;
  parent: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  readonly attrs = new Map<string, string>();
  readonly listeners = new Map<string, ((e: EventLike) => void)[]>();
  focused = false;
  #text: string | null = null;
  #id = "";
  #hidden = false;
  #tab = -1;
  #cls = "";

  constructor(
    readonly doc: FakeDocument,
    readonly tag: string,
  ) {
    this.style = new FakeStyle(doc) as unknown as StyleLike;
  }

  get id(): string {
    return this.#id;
  }
  set id(v: string) {
    this.doc.writes++;
    this.#id = v;
  }
  get className(): string {
    return this.#cls;
  }
  set className(v: string) {
    this.doc.writes++;
    this.#cls = v;
  }
  get hidden(): boolean {
    return this.#hidden;
  }
  set hidden(v: boolean) {
    this.doc.writes++;
    this.#hidden = v;
  }
  get tabIndex(): number {
    return this.#tab;
  }
  set tabIndex(v: number) {
    this.doc.writes++;
    this.#tab = v;
  }
  get textContent(): string | null {
    return this.#text;
  }
  set textContent(v: string | null) {
    this.doc.writes++;
    this.#text = v;
  }

  setAttribute(name: string, value: string): void {
    this.doc.writes++;
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.doc.writes++;
    this.attrs.delete(name);
  }
  attr(name: string): string | undefined {
    return this.attrs.get(name);
  }
  append(...kids: ElementLike[]): void {
    for (const k of kids as FakeElement[]) {
      this.doc.writes++;
      k.parent?.children.splice(k.parent.children.indexOf(k), 1);
      k.parent = this;
      this.children.push(k);
    }
  }
  remove(): void {
    if (this.parent === null) return;
    this.doc.writes++;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  focus(): void {
    const old = this.doc.active;
    if (old === this) return;
    if (old !== null) {
      old.focused = false;
      old.fire("blur");
    }
    this.doc.active = this;
    this.focused = true;
    this.fire("focus");
  }
  addEventListener(type: string, listener: (e: EventLike) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, listener: (e: EventLike) => void): void {
    const list = this.listeners.get(type);
    if (list === undefined) return;
    const i = list.indexOf(listener);
    if (i >= 0) list.splice(i, 1);
  }
  /** Delivers an event, as a browser would. Returns whether `preventDefault` was called. */
  fire(type: string, init: Partial<EventLike> = {}): boolean {
    let prevented = false;
    const e: EventLike = { type, ...init, preventDefault: () => void (prevented = true) };
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(e);
    return prevented;
  }
  /** Every descendant, depth first. */
  all(): FakeElement[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  /** Descendants with this ARIA role (explicit attribute or the native one). */
  byRole(role: string): FakeElement[] {
    const native: Record<string, string> = { button: "button", p: "text", h2: "heading" };
    return this.all().filter((e) => (e.attrs.get("role") ?? native[e.tag]) === role);
  }
}

/** A canvas of the fake DOM. */
export class FakeCanvasElement extends FakeElement implements CanvasLike {
  width = 480;
  height = 320;
  offsetLeft = 0;
  offsetTop = 0;
  constructor(doc: FakeDocument) {
    super(doc, "canvas");
  }
  get parentElement(): ElementLike | null {
    return this.parent;
  }
}

/** A document that makes `FakeElement`s and counts every mutation. */
export class FakeDocument implements DocumentLike {
  /** DOM mutations so far: attribute, style, text, structure. */
  writes = 0;
  active: FakeElement | null = null;
  readonly body = new FakeElement(this, "body");
  createElement(tag: string): FakeElement {
    return new FakeElement(this, tag);
  }
}

/** A page whose `window` and `document` events the test fires by hand. */
export class FakePage implements PageLike {
  hidden = false;
  readonly handlers = new Map<string, ((e: EventLike) => void)[]>();
  readonly window = this.target("window");
  readonly document: VisibilityTarget;
  constructor() {
    const self = this;
    const t = this.target("document");
    this.document = {
      get hidden(): boolean {
        return self.hidden;
      },
      addEventListener: t.addEventListener,
      removeEventListener: t.removeEventListener,
    };
  }
  private target(prefix: string): { addEventListener(t: string, l: (e: EventLike) => void): void; removeEventListener(t: string, l: (e: EventLike) => void): void } {
    return {
      addEventListener: (t, l) => {
        const k = `${prefix}:${t}`;
        this.handlers.set(k, [...(this.handlers.get(k) ?? []), l]);
      },
      removeEventListener: (t, l) => {
        const k = `${prefix}:${t}`;
        this.handlers.set(
          k,
          (this.handlers.get(k) ?? []).filter((f) => f !== l),
        );
      },
    };
  }
  fire(target: "window" | "document", type: string): void {
    for (const fn of this.handlers.get(`${target}:${type}`) ?? []) fn({ type });
  }
  listenerCount(): number {
    let n = 0;
    for (const l of this.handlers.values()) n += l.length;
    return n;
  }
}

/** Storage in a `Map`. `fail` makes every call throw, like a blocked or full store. */
export class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  fail = false;
  getItem(key: string): string | null {
    if (this.fail) throw new Error("storage blocked");
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.fail) throw new Error("quota exceeded");
    this.data.set(key, value);
  }
}

/** The view model the test scenes bind to. */
export const VIEW_MODEL = `viewmodel Player {
  hp: number = 72 range 0..100
  score: number = 120
  name: text = "BOO!"
}
`;

/** The standard scene: an image, a progress bar, bound text, a button and a checkbox. */
export const SCENE = `artboard A 96x64 bg=k label="Test HUD" {
  sprite gem at 10,10 { Accessible { role: img  label: "Gem" } }
  nineslice hp_bar: bar at 38,32 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100 { Accessible { role: progressbar  label: "Health" } }
  }
  text score at 28,43 color=c bind "SCORE {Player.score}" { Accessible { role: text  announce: polite } }
  rect jump_btn at 4,50 size 20x10 fill=s { Accessible { role: button  label: "Jump" } }
  rect sound_box at 30,50 size 8x8 fill=w { Accessible { role: checkbox  label: "Sound" } }
}
`;

/** Everything one test needs. */
export interface Loaded {
  scene: Scene;
  assets: RenderAssets;
  renderer: SceneRenderer;
  fx: FxState;
  backend: Backend;
  a11y: A11y;
  doc: FakeDocument;
  canvas: FakeCanvasElement;
  parent: FakeElement;
  storage: MemoryStorage;
  vm: Record<string, unknown>;
  advance(frames?: number): void;
}

/**
 * Loads a scene (`SCENE` by default) with the fx and a11y components and attaches accessibility to a fake DOM. The layout is
 * 480x320 at DPR 1, so the integer scale is 5.
 *
 * @example
 * const t = loadA11y();
 * t.advance();
 * t.a11y.mirror.container.byRole("progressbar");
 */
export function loadA11y(body: string = SCENE, options: Partial<A11yOptions> = {}): Loaded {
  const source = `griddle 1\n${PALETTE}${VIEW_MODEL}${body}`;
  const { file, diagnostics } = parse(source);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) throw new Error(errors.map(formatDiagnostic).join("\n"));
  const registry = new ComponentRegistry();
  registry.registerModule(fxComponents, { source: "builtin" });
  registry.registerModule(a11yComponents, { source: "builtin" });
  const { scene, diagnostics: loadDiagnostics } = loadScene(file, { registry });
  const bad = loadDiagnostics.filter((d) => d.severity === "error");
  if (bad.length > 0) throw new Error(bad.map(formatDiagnostic).join("\n"));
  const assets = new RenderAssets(buildAssetsData(file).data);
  const artboard = file.decls.find((d): d is ArtboardNode => d.kind === "artboard")!;
  const renderer = new SceneRenderer(assets);
  renderer.background = assets.backgroundOf(artboard.name);
  const fx = fxOf(scene).bind(renderer);
  const { backend, ctx } = fakeCanvas2D();
  ctx.recording = false;
  assets.upload(backend);

  const doc = new FakeDocument();
  const parent = doc.createElement("div");
  const canvas = new FakeCanvasElement(doc);
  parent.append(canvas);
  doc.body.append(parent);
  const storage = new MemoryStorage();
  const a11y = attachA11y({
    scene,
    assets,
    backend,
    canvas,
    renderer,
    gameId: "test",
    label: artboard.label,
    document: doc,
    page: null,
    storage,
    ...options,
  });
  a11y.setLayout(computeLayout(480, 320, 1, 96, 64), 1);
  return {
    scene,
    assets,
    renderer,
    fx,
    backend,
    a11y,
    doc,
    canvas,
    parent,
    storage,
    vm: scene.viewModels.get("Player")!.data,
    advance(frames = 1) {
      for (let i = 0; i < frames; i++) {
        scene.advance(1 / 60);
        a11y.update();
      }
    },
  };
}

/** 40 images and 10 buttons spread over the artboard. */
export function budgetBody(): string {
  const nodes: string[] = [];
  for (let i = 0; i < 50; i++) {
    const x = (i % 10) * 9;
    const y = Math.floor(i / 10) * 9;
    const role = i < 40 ? "img" : "button";
    nodes.push(`  rect n${i} at ${x},${y} size 6x6 fill=w { Accessible { role: ${role}  label: "Node ${i}" } }`);
  }
  return `artboard A 96x64 bg=k {\n  camera main { Camera { } }\n${nodes.join("\n")}\n}`;
}
