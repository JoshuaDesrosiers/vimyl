/**
 * The accessible DOM mirror.
 *
 * One container element sits over the canvas (`position: absolute`, `pointer-events: none`). Every node with an enabled
 * `Accessible` whose role is not `none` gets one real element in it (`button`, `h2`, `p`, `div role="progressbar"`, ...),
 * in scene order, so Tab and the screen reader's reading order follow the picture. The elements are invisible with
 * `opacity: 0`, not `display: none`, so magnifiers and touch exploration still land on them, and each one is placed over
 * its node's on-screen rectangle (`rect.ts`, scaled by the integer upscale).
 *
 * `update()` runs once a frame after `scene.advance`. For each mirrored node it compares a handful of numbers and
 * references with what it wrote last time and touches the DOM only for what changed; a frame in which nothing changed does
 * no DOM work and allocates nothing. The set of mirrored nodes itself is tracked by `Accessible.onEnable/onDisable`
 * (`membersOf`), so the scene is walked only when that set changed.
 *
 * Values come from the same bindings as the visuals: a progress node's `value` and a text node's `text` are what the
 * binding graph wrote this frame, so the mirror cannot disagree with the picture.
 */
import { NF, type Scene, type SceneNode } from "@griddle/core";
import type { RenderAssets } from "@griddle/render";
import { Accessible, isInteractive, membersOf, type Members } from "./accessible";
import { applyMirrorStyle, type DocumentLike, type ElementLike, type EventLike } from "./dom";
import { LiveRegions } from "./live-regions";
import type { NodeInputs } from "./node-inputs";
import { NodeRects } from "./rect";

/** A node hidden with `visible = false` leaves the accessible tree only after this long (timeline blinks must not make screen readers chatter). */
export const HIDE_DELAY_MS = 500;
/** At most one announcement per node in this many milliseconds. */
export const ANNOUNCE_GAP_MS = 500;

/** What the mirror tells the host when a person operates a control. */
export interface MirrorSink {
  /** A button or checkbox was activated (click, Enter, Space, assistive technology). */
  activate(node: SceneNode, component: Accessible): void;
  /** A slider was nudged: -1 for less, +1 for more. */
  adjust(node: SceneNode, component: Accessible, direction: -1 | 1): void;
}

/** Where the canvas is and how the artboard sits in it. All set by {@link Mirror.setView}. */
export interface MirrorView {
  /** Integer upscale factor. */
  scale: number;
  /** Device pixels per CSS pixel. */
  dpr: number;
  /** Device pixel position of the artboard's left and top edge in the canvas's backing store. */
  offsetX: number;
  offsetY: number;
  /** CSS pixel position of the canvas in its parent, and its CSS size. */
  left: number;
  top: number;
  cssW: number;
  cssH: number;
}

const N_HIDE = 0;
const N_ANNOUNCE = 1;
const N_VALUE = 2;
const N_MIN = 3;
const N_MAX = 4;

/** One mirrored node. Numbers that change live in `n` (a typed array), so writing them never boxes a double. */
class Entry {
  el: ElementLike | null = null;
  desc: ElementLike | null = null;
  role = "none";
  shown = false;
  name = "";
  descText = "";
  text: string;
  announce = "off";
  tab = -1;
  checked: boolean | null = null;
  valueSet = false;
  viewSeen = -1;
  pending = false;
  readonly idName: string;
  readonly n = Float64Array.of(-1, -1e9, 0, 0, 0);
  readonly r = new Int32Array(4);
  readonly handlers: [string, (e: EventLike) => void][] = [];

  constructor(
    readonly comp: Accessible,
    readonly node: SceneNode,
  ) {
    this.text = node.text;
    this.idName = node.id.replace(/_/g, " ");
  }
}

function px(v: number): string {
  return `${Math.round(v * 100) / 100}px`;
}

/**
 * The mirror of one scene.
 *
 * @example
 * const mirror = new Mirror({ scene, assets, doc: document, parent: canvas.parentElement, inputs, sink });
 * mirror.setView({ scale: 5, dpr: 1, offsetX: 0, offsetY: 0, left: 0, top: 0, cssW: 480, cssH: 320 });
 * scene.advance(dt);
 * mirror.update();
 */
export class Mirror {
  /** The element that holds the mirror, a sibling of the canvas. */
  readonly container: ElementLike;
  readonly live: LiveRegions;
  readonly rects: NodeRects;
  /** Entries in scene order. */
  entries: Entry[] = [];

  readonly #scene: Scene;
  readonly #doc: DocumentLike;
  readonly #inputs: NodeInputs;
  readonly #sink: MirrorSink;
  readonly #members: Members;
  readonly #byComp = new Map<Accessible, Entry>();
  readonly #clock = new Float64Array(1);
  readonly #tmp = new Int32Array(4);
  readonly #view: MirrorView = { scale: 1, dpr: 1, offsetX: 0, offsetY: 0, left: 0, top: 0, cssW: 0, cssH: 0 };
  #viewVersion = 0;
  #seen = -1;
  #pointer = false;
  #nextId = 0;
  readonly #uid: number;
  #onRebuild: (() => void) | null = null;

  constructor(options: { scene: Scene; assets: RenderAssets; doc: DocumentLike; parent: ElementLike; inputs: NodeInputs; sink: MirrorSink; rects?: NodeRects }) {
    this.#scene = options.scene;
    this.#doc = options.doc;
    this.#inputs = options.inputs;
    this.#sink = options.sink;
    this.#members = membersOf(options.scene);
    this.rects = options.rects ?? new NodeRects(options.scene, options.assets);
    this.#uid = ++uids;
    const c = options.doc.createElement("div");
    c.className = "griddle-a11y";
    c.style.position = "absolute";
    c.style.left = "0";
    c.style.top = "0";
    c.style.overflow = "hidden";
    c.style.pointerEvents = "none";
    this.container = c;
    options.parent.append(c);
    this.live = new LiveRegions(options.doc, c);
  }

  /** Called after the set of mirrored nodes was rebuilt (the canvas role depends on it). */
  set onRebuild(fn: (() => void) | null) {
    this.#onRebuild = fn;
  }

  /**
   * Tells the mirror where the canvas is and how the artboard sits in it. Every element is placed again by the next `update`.
   *
   * @example
   * mirror.setView({ scale: layout.scale, dpr: 1.25, offsetX: layout.offsetX, offsetY: layout.offsetY, left: canvas.offsetLeft, top: canvas.offsetTop, cssW: layout.styleW, cssH: layout.styleH });
   */
  setView(v: MirrorView): void {
    Object.assign(this.#view, v);
    this.#viewVersion++;
    const s = this.container.style;
    s.left = px(v.left);
    s.top = px(v.top);
    s.width = px(v.cssW);
    s.height = px(v.cssH);
  }

  /** The element mirroring a node, or `null`. */
  elementOf(node: SceneNode): ElementLike | null {
    for (let i = 0; i < this.entries.length; i++) if (this.entries[i]!.node === node) return this.entries[i]!.el;
    return null;
  }

  /** Number of nodes that currently have an element. */
  get count(): number {
    let n = 0;
    for (let i = 0; i < this.entries.length; i++) if (this.entries[i]!.el !== null) n++;
    return n;
  }

  /**
   * Brings the DOM up to date with the scene. Call once per frame after `scene.advance`. Writes only what changed.
   *
   * @example
   * scene.advance(dt);
   * mirror.update();
   */
  update(): void {
    if (this.#members.version !== this.#seen) this.#rebuild();
    const entries = this.entries;
    if (entries.length > 0) {
      this.#clock[0] = this.#scene.time.now;
      for (let i = 0; i < entries.length; i++) this.#sync(entries[i]!);
    }
    this.live.flush();
    this.#inputs.endFrame(this.#scene.time.frame);
  }

  /** Removes the mirror from the page and detaches every listener. */
  dispose(): void {
    for (const e of this.entries) this.#destroyElement(e);
    this.entries = [];
    this.#byComp.clear();
    this.live.dispose();
    this.container.remove();
  }

  // ------------------------------------------------------------------ set of nodes

  #rebuild(): void {
    this.#seen = this.#members.version;
    const byNode = new Map<SceneNode, Accessible>();
    for (const c of this.#members.list) byNode.set(c.node, c);
    const ordered: Entry[] = [];
    const visit = (n: SceneNode): void => {
      const c = byNode.get(n);
      if (c !== undefined) {
        let e = this.#byComp.get(c);
        if (e === undefined) {
          e = new Entry(c, n);
          this.#byComp.set(c, e);
        }
        ordered.push(e);
      }
      for (let i = 0; i < n.children.length; i++) visit(n.children[i]!);
    };
    visit(this.#scene.root);
    const keep = new Set(ordered);
    for (const e of this.entries) {
      if (!keep.has(e)) {
        this.#byComp.delete(e.comp);
        this.#destroyElement(e);
      }
    }
    this.entries = ordered;
    // Scene order is DOM order: appending an element that is already in the container moves it.
    for (const e of ordered) {
      if (e.el !== null) {
        this.container.append(e.el);
        if (e.desc !== null) this.container.append(e.desc);
      }
    }
    if (this.#onRebuild !== null) this.#onRebuild();
  }

  #destroyElement(e: Entry): void {
    if (e.el !== null) {
      for (const [type, fn] of e.handlers) e.el.removeEventListener(type, fn);
      e.el.remove();
    }
    e.handlers.length = 0;
    if (e.desc !== null) e.desc.remove();
    e.el = null;
    e.desc = null;
    e.descText = "";
    e.name = "";
    e.checked = null;
    e.valueSet = false;
    e.tab = -1;
    e.viewSeen = -1;
    e.shown = false;
    e.role = "none";
  }

  // ------------------------------------------------------------------ one node

  #sync(e: Entry): void {
    const c = e.comp;
    const node = e.node;
    const flags = this.#scene.flags[node.slot]!;
    const now = this.#clock[0]!;
    let show = (flags & NF.activeInHierarchy) !== 0 && !node.pooled && !c.hidden && c.role !== "none";
    if (show && (flags & NF.visible) === 0) {
      if (e.n[N_HIDE]! < 0) e.n[N_HIDE] = now;
      else if (now - e.n[N_HIDE]! >= HIDE_DELAY_MS) show = false;
    } else e.n[N_HIDE] = -1;

    if (c.role !== e.role && show) this.#create(e, c.role);
    if (show !== e.shown) {
      e.shown = show;
      if (e.el !== null) {
        e.el.hidden = !show;
        e.viewSeen = -1;
      }
    }
    if (!show || e.el === null) return;
    this.#place(e);
    this.#content(e);
  }

  #place(e: Entry): void {
    const el = e.el!;
    const t = this.#tmp;
    this.rects.rectOf(e.node, t);
    const r = e.r;
    if (e.viewSeen === this.#viewVersion && r[0] === t[0] && r[1] === t[1] && r[2] === t[2] && r[3] === t[3]) return;
    e.viewSeen = this.#viewVersion;
    r[0] = t[0]!;
    r[1] = t[1]!;
    r[2] = t[2]!;
    r[3] = t[3]!;
    const v = this.#view;
    const k = v.scale / v.dpr;
    el.style.left = px(v.offsetX / v.dpr + t[0]! * k);
    el.style.top = px(v.offsetY / v.dpr + t[1]! * k);
    el.style.width = px(t[2]! * k);
    el.style.height = px(t[3]! * k);
  }

  #content(e: Entry): void {
    const c = e.comp;
    const node = e.node;
    const el = e.el!;
    const role = e.role;

    if (role === "text") {
      const text = node.text !== "" ? node.text : c.label;
      if (text !== e.name) {
        e.name = text;
        el.textContent = text;
      }
    } else {
      const name = c.label !== "" ? c.label : node.type === "text" && node.text !== "" ? node.text : e.idName;
      if (name !== e.name) {
        e.name = name;
        if (role === "button" || role === "checkbox" || role === "heading") el.textContent = name;
        else el.setAttribute("aria-label", name);
      }
    }

    if (c.description !== e.descText) this.#describe(e, c.description);

    if (isInteractive(role)) {
      const tab = c.tabIndex > 0 ? c.tabIndex | 0 : 0;
      if (tab !== e.tab) {
        e.tab = tab;
        el.tabIndex = tab;
      }
    }

    if (role === "progressbar" || role === "slider") {
      const value = node.value;
      const min = c.valueMin;
      const max = c.valueMax;
      const n = e.n;
      if (!e.valueSet || n[N_VALUE] !== value || n[N_MIN] !== min || n[N_MAX] !== max) {
        if (!e.valueSet || n[N_MIN] !== min) el.setAttribute("aria-valuemin", String(min));
        if (!e.valueSet || n[N_MAX] !== max) el.setAttribute("aria-valuemax", String(max));
        e.valueSet = true;
        n[N_VALUE] = value;
        n[N_MIN] = min;
        n[N_MAX] = max;
        el.setAttribute("aria-valuenow", String(Math.round((min + value * (max - min)) * 100) / 100));
      }
    } else if (role === "checkbox" && c.checked !== e.checked) {
      e.checked = c.checked;
      el.setAttribute("aria-checked", c.checked ? "true" : "false");
    }

    if (node.type === "text") this.#announceText(e);
  }

  #describe(e: Entry, text: string): void {
    e.descText = text;
    const el = e.el!;
    if (text === "") {
      if (e.desc !== null) e.desc.remove();
      e.desc = null;
      el.removeAttribute("aria-describedby");
      return;
    }
    if (e.desc === null) {
      const d = this.#doc.createElement("div");
      applyMirrorStyle(d.style, false);
      d.style.width = "1px";
      d.style.height = "1px";
      d.id = `griddle-a11y-${this.#uid}-d${this.#nextId++}`;
      d.className = "griddle-a11y-desc";
      e.desc = d;
      this.container.append(d);
      el.setAttribute("aria-describedby", d.id);
    }
    e.desc.textContent = text;
  }

  /** A changed text node is announced at once, then at most once per 500 ms; the last text always gets through. */
  #announceText(e: Entry): void {
    const node = e.node;
    const c = e.comp;
    const text = node.text;
    if (text !== e.text) {
      e.text = text;
      e.pending = true;
    }
    if (!e.pending) return;
    if (c.announce === "off") {
      e.pending = false;
      return;
    }
    const now = this.#clock[0]!;
    if (now - e.n[N_ANNOUNCE]! >= ANNOUNCE_GAP_MS) {
      e.pending = false;
      e.n[N_ANNOUNCE] = now;
      this.live.announce(text, c.announce === "assertive" ? "assertive" : "polite");
    }
  }

  // ------------------------------------------------------------------ elements

  /** Makes the element for a role (replacing the old one). */
  #create(e: Entry, role: string): void {
    this.#destroyElement(e);
    e.role = role;
    const tag = TAGS[role];
    if (tag === undefined) return;
    const el = this.#doc.createElement(tag);
    const interactive = isInteractive(role);
    applyMirrorStyle(el.style, interactive);
    el.hidden = true;
    el.className = `griddle-a11y-${role}`;
    if (tag === "button") el.setAttribute("type", "button");
    if (ARIA_ROLES[role] !== undefined) el.setAttribute("role", ARIA_ROLES[role]!);
    if (role === "heading") el.setAttribute("aria-level", "2");
    if (role === "dialog") el.setAttribute("aria-modal", "false");
    e.el = el;
    if (interactive) this.#listen(e, el);
    // Right after the previous element in scene order, or at the end: a rebuild fixes the order of everything.
    this.container.append(el);
    this.#seen = -1;
  }

  #on(e: Entry, el: ElementLike, type: string, fn: (ev: EventLike) => void): void {
    el.addEventListener(type, fn);
    e.handlers.push([type, fn]);
  }

  #listen(e: Entry, el: ElementLike): void {
    const slot = e.node.slot;
    const inputs = this.#inputs;
    const scene = this.#scene;
    this.#on(e, el, "focus", () => {
      let visible = !this.#pointer;
      if (el.matches !== undefined) {
        try {
          visible = el.matches(":focus-visible");
        } catch {
          // A browser that does not know :focus-visible keeps the pointer rule.
        }
      }
      inputs.focus(slot, visible);
    });
    this.#on(e, el, "blur", () => inputs.blur(slot));
    this.#on(e, el, "pointerenter", () => inputs.enter(slot));
    this.#on(e, el, "pointerleave", () => inputs.leave(slot));
    this.#on(e, el, "pointerdown", (ev) => {
      this.#pointer = true;
      inputs.down(slot);
      // Capture the pointer so its release reaches this control even when it happens outside it (or outside the window):
      // a button held down stays pressed until the button is let go, wherever that is.
      const id = (ev as { pointerId?: number }).pointerId;
      const cap = (el as { setPointerCapture?(id: number): void }).setPointerCapture;
      if (id !== undefined && typeof cap === "function") {
        try {
          cap.call(el, id);
        } catch {
          // The pointer is already gone (a synthetic event): the normal up still arrives.
        }
      }
    });
    const release = (): void => {
      this.#pointer = false;
      inputs.up(slot);
    };
    this.#on(e, el, "pointerup", release);
    this.#on(e, el, "pointercancel", release);
    // Capture lost without an up (the window lost focus, an alert opened): release too, so nothing stays pressed.
    this.#on(e, el, "lostpointercapture", release);
    this.#on(e, el, "click", (ev) => {
      // A click with a pointer already went through enter/down/up. One without (Enter, Space, a screen reader's "activate", a switch) did not.
      if (ev.detail === 0 || ev.detail === undefined) inputs.activate(slot, scene.time.frame);
      if (e.role === "checkbox") e.comp.checked = !e.comp.checked;
      this.#sink.activate(e.node, e.comp);
    });
    if (e.role === "slider") {
      this.#on(e, el, "keydown", (ev) => {
        this.#pointer = false;
        const k = ev.key;
        const dir = k === "ArrowRight" || k === "ArrowUp" ? 1 : k === "ArrowLeft" || k === "ArrowDown" ? -1 : 0;
        if (dir === 0) return;
        ev.preventDefault?.();
        this.#sink.adjust(e.node, e.comp, dir);
      });
    } else {
      this.#on(e, el, "keydown", () => {
        this.#pointer = false;
      });
    }
  }
}

let uids = 0;

/** Element tag per role. A checkbox is a `button` with `role="checkbox"`, which gets Enter and Space for free. */
const TAGS: Readonly<Record<string, string | undefined>> = {
  button: "button",
  checkbox: "button",
  slider: "div",
  progressbar: "div",
  text: "p",
  heading: "h2",
  dialog: "div",
  img: "div",
};

/** Explicit ARIA role per role; native elements (`button`, `p`, `h2`) need none. */
const ARIA_ROLES: Readonly<Record<string, string | undefined>> = {
  checkbox: "checkbox",
  slider: "slider",
  progressbar: "progressbar",
  dialog: "dialog",
  img: "img",
};
