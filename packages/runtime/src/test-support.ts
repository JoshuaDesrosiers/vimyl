/**
 * TEST-ONLY helpers for the runtime tests, benchmarks and allocation test: a fake page (container, canvas, timers, frame loop,
 * resize observer) and a `PlayerHost` made of it, backed by the fake GL and 2D contexts of `@griddle/render`'s tests.
 */
import type { EventTargetLike, LoopHost, VisibilityHost } from "@griddle/core";
import { BackendUnavailableError, Canvas2DBackend, createBackend, type Backend, type BackendChoice } from "@griddle/render";
import { FakeDocument, FakeElement, FakePage, MemoryStorage } from "../../a11y/src/test-support";
import { FakeCanvas, fakeEnv } from "../../render/src/test-fakes";
import type { BackendHooks, PlayerHost } from "./host";
import type { MountOptions } from "./player";

/** A container with a size. `clientWidth` and `clientHeight` are what the player measures. */
export class TestContainer extends FakeElement {
  constructor(
    doc: FakeDocument,
    public w = 480,
    public h = 320,
  ) {
    super(doc, "div");
  }
  get clientWidth(): number {
    return this.w;
  }
  get clientHeight(): number {
    return this.h;
  }
  getBoundingClientRect(): { width: number; height: number; left: number; top: number } {
    return { width: this.w, height: this.h, left: 0, top: 0 };
  }
  get ownerDocument(): FakeDocument {
    return this.doc;
  }
  /** The mirror's elements (the canvas is not one: it has no ARIA role of its own to look up). */
  override all(): FakeElement[] {
    return this.children.flatMap((c) => (c instanceof TestCanvas ? [] : [c, ...c.all()]));
  }
  get element(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

/** A canvas that is both a fake GL/2D host (`FakeCanvas`) and enough of an element for the player and `@griddle/a11y`. */
export class TestCanvas extends FakeCanvas {
  parent: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  id = "";
  className = "";
  hidden = false;
  tabIndex = -1;
  textContent: string | null = null;
  offsetLeft = 0;
  offsetTop = 0;
  focused = false;
  removed = false;
  constructor(readonly doc: FakeDocument) {
    super();
    (this.style as Record<string, string>)["cssText"] = "";
  }
  get parentElement(): FakeElement | null {
    return this.parent;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  matches(): boolean {
    return false;
  }
  focus(): void {
    this.focused = true;
  }
  append(): void {}
  remove(): void {
    this.removed = true;
    if (this.parent === null) return;
    this.parent.children.splice(this.parent.children.indexOf(this as unknown as FakeElement), 1);
    this.parent = null;
  }
  replaceWith(next: TestCanvas): void {
    const parent = this.parent;
    if (parent === null) return;
    const i = parent.children.indexOf(this as unknown as FakeElement);
    parent.children.splice(i, 1, next as unknown as FakeElement);
    next.parent = parent;
    this.parent = null;
  }
  getBoundingClientRect(): { width: number; height: number; left: number; top: number } {
    return { width: this.width, height: this.height, left: 0, top: 0 };
  }
  get element(): HTMLCanvasElement {
    return this as unknown as HTMLCanvasElement;
  }
}

/** A frame loop the test drives by hand. */
export class ManualLoop implements LoopHost {
  /** The clock in ms. Kept in a typed array, so advancing it never allocates (the allocation test drives the real loop with it). */
  readonly #clock = new Float64Array(1);
  get time(): number {
    return this.#clock[0]!;
  }
  set time(v: number) {
    this.#clock[0] = v;
  }
  callback: ((t: number) => void) | null = null;
  requests = 0;
  cancels = 0;
  now(): number {
    return this.time;
  }
  request(cb: (t: number) => void): number {
    this.requests++;
    this.callback = cb;
    return this.requests;
  }
  cancel(): void {
    this.cancels++;
    this.callback = null;
  }
  /** True while a frame is scheduled. */
  get scheduled(): boolean {
    return this.callback !== null;
  }
  /** Runs the scheduled frame `ms` later. Returns false when none was scheduled. */
  frame(ms = 1000 / 60): boolean {
    const cb = this.callback;
    if (cb === null) return false;
    this.callback = null;
    this.#clock[0] = this.#clock[0]! + ms;
    cb(this.#clock[0]!);
    return true;
  }
  run(frames: number, ms = 1000 / 60): void {
    for (let i = 0; i < frames; i++) this.frame(ms);
  }
}

/** Timers the test fires by hand. */
export class ManualTimers {
  next = 1;
  readonly pending = new Map<number, () => void>();
  set(cb: () => void): number {
    const id = this.next++;
    this.pending.set(id, cb);
    return id;
  }
  clear(id: number): void {
    this.pending.delete(id);
  }
  /** Runs every pending timer. */
  fire(): void {
    for (const [id, cb] of [...this.pending]) {
      this.pending.delete(id);
      cb();
    }
  }
}

/** Counts listeners added to and removed from the input target, to prove nothing is left behind. */
export class CountingTarget implements EventTargetLike {
  live = 0;
  constructor(private readonly inner: EventTarget) {}
  addEventListener(type: string, listener: (event: never) => void): void {
    this.live++;
    this.inner.addEventListener(type, listener as unknown as EventListener);
  }
  removeEventListener(type: string, listener: (event: never) => void): void {
    this.live--;
    this.inner.removeEventListener(type, listener as unknown as EventListener);
  }
}

/** The fake page and the host built from it. */
export interface TestPage {
  doc: FakeDocument;
  page: FakePage;
  storage: MemoryStorage;
  container: TestContainer;
  loop: ManualLoop;
  timers: ManualTimers;
  host: PlayerHost;
  dpr: { value: number };
  /** Every canvas the host made. */
  canvases: TestCanvas[];
  /** Every backend the host made. */
  backends: Backend[];
  /** The input targets, with their live listener counts. */
  inputs: CountingTarget[];
  /** Resize observers still registered. */
  observers: Set<() => void>;
  hidden: { value: boolean };
  /** Hides or shows the page and tells the subscribers (`visibilitychange`). */
  setHidden(hidden: boolean): void;
  /** Tells every resize observer the box changed. */
  resize(w?: number, h?: number): void;
  /** `mount()` options that put accessibility on the fake page. */
  options(extra?: MountOptions): MountOptions;
}

/**
 * A page of fakes. `pageOptions.webgl2 = false` makes `getContext("webgl2")` refuse (Canvas2D fallback).
 *
 * @example
 * const t = testPage();
 * const player = await mount(t.container.element, bundle, t.options());
 * t.loop.run(10);
 */
export function testPage(pageOptions: { webgl2?: boolean; width?: number; height?: number } = {}): TestPage {
  const doc = new FakeDocument();
  const page = new FakePage();
  const storage = new MemoryStorage();
  const container = new TestContainer(doc, pageOptions.width ?? 480, pageOptions.height ?? 320);
  doc.body.append(container);
  const loop = new ManualLoop();
  const timers = new ManualTimers();
  const dpr = { value: 1 };
  const canvases: TestCanvas[] = [];
  const backends: Backend[] = [];
  const inputs: CountingTarget[] = [];
  const observers = new Set<() => void>();
  const hidden = { value: false };
  const subs = new Set<() => void>();
  const visibility: VisibilityHost = {
    get hidden() {
      return hidden.value;
    },
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
  const webgl2 = pageOptions.webgl2 !== false;

  const make = (canvas: TestCanvas, choice: BackendChoice, hooks: BackendHooks): Backend => {
    if (!webgl2) canvas.refuse.add("webgl2");
    let backend: Backend;
    if (choice === "canvas2d" || (choice === "auto" && !webgl2)) {
      backend = new Canvas2DBackend(canvas.element, canvas.getContext("2d") as never, fakeEnv(canvas), hooks);
    } else {
      try {
        backend = createBackend(canvas.element, { backend: choice, ...hooks });
      } catch (e) {
        if (e instanceof BackendUnavailableError && choice === "auto") backend = new Canvas2DBackend(canvas.element, canvas.getContext("2d") as never, fakeEnv(canvas), hooks);
        else throw e;
      }
    }
    backends.push(backend);
    return backend;
  };

  const host: PlayerHost = {
    loop,
    visibility,
    devicePixelRatio: () => dpr.value,
    createCanvas: () => {
      const c = new TestCanvas(doc);
      canvases.push(c);
      return c.element;
    },
    createBackend: (canvas, choice, hooks) => make(canvas as unknown as TestCanvas, choice, hooks),
    observeResize: (_el, cb) => {
      observers.add(cb);
      return () => observers.delete(cb);
    },
    inputTarget: (canvas) => {
      const t = new CountingTarget(canvas as unknown as EventTarget);
      inputs.push(t);
      return t;
    },
    setTimeout: (cb) => timers.set(cb),
    clearTimeout: (id) => timers.clear(id),
  };

  return {
    doc,
    page,
    storage,
    container,
    loop,
    timers,
    host,
    dpr,
    canvases,
    backends,
    inputs,
    observers,
    hidden,
    setHidden(h) {
      hidden.value = h;
      for (const cb of [...subs]) cb();
    },
    resize(w, h) {
      if (w !== undefined) container.w = w;
      if (h !== undefined) container.h = h;
      for (const cb of [...observers]) cb();
    },
    options(extra = {}) {
      const a11y = typeof extra.a11y === "object" ? extra.a11y : {};
      return { ...extra, host, a11y: extra.a11y === false ? false : { document: doc as never, page: page as never, storage, ...a11y } };
    },
  };
}
