/**
 * `<griddle-player>`: the player as a custom element.
 *
 * ```html
 * <script type="module">import "@griddle/runtime/element";</script>
 * <griddle-player src="hud.grdb" artboard="Hud" data-player-hp="50" style="width: 480px; height: 320px"></griddle-player>
 * ```
 *
 * - Attributes: `src` (a bundle or `.grd` URL), `artboard`, `backend` (`auto`, `webgl2`, `canvas2d`), `fit` (`integer`, `contain`,
 *   `fixed`), `scale`, `autoplay` (on unless `"false"`), `a11y` (`"off"` leaves the accessibility layer out).
 * - `data-<viewmodel>-<property>="value"` sets a view model property: `data-player-hp="50"`, `data-player-is-hurt` fires a trigger.
 *   Names ignore case, `-` and `_`. Changing the attribute later writes the value again.
 * - Events (bubbling, composed): `griddle-ready` (`detail: { player }`), `griddle-state` (`{ machine, state }`), `griddle-event`
 *   (`{ name, payload }`), `griddle-error` (`{ diagnostics }`, when the player could not start).
 * - Properties: `player`, `bundle` (a `GriddleBundle` object instead of `src`), `scripts` (script modules for `.grd` source),
 *   `whenReady()`.
 *
 * The canvas and the accessibility mirror live in a shadow root, so page styles do not reach them. Importing this module
 * defines the element, once (`customElements.get` is checked), and is its only side effect.
 */
import type { Diagnostic } from "@griddle/lang";
import type { GriddleBundle } from "./bundle";
import type { ScriptModules } from "./source";
import { FIT_MODES, type FitMode } from "./fit";
import { tryMount, type MountOptions, type Player } from "./player";

/** The attributes that restart the player when they change. */
const REMOUNT = ["src", "artboard", "backend", "fit", "scale", "a11y"] as const;

const BACKENDS = ["auto", "webgl2", "canvas2d"] as const;

const STYLE = `:host{display:block;position:relative;overflow:hidden}
:host([hidden]){display:none}
.stage{position:relative;width:100%;height:100%;min-height:1px}
canvas{image-rendering:pixelated}`;

/** `data-player-hp` to `{ view: "player", prop: "hp" }`: the first word is the view model, the rest the property. */
export function parseDataAttribute(name: string): { view: string; prop: string } | null {
  if (!name.startsWith("data-")) return null;
  const rest = name.slice(5);
  const dash = rest.indexOf("-");
  if (dash <= 0 || dash === rest.length - 1) return null;
  return { view: rest.slice(0, dash), prop: rest.slice(dash + 1) };
}

const Base: typeof HTMLElement = typeof HTMLElement === "undefined" ? (class {} as unknown as typeof HTMLElement) : HTMLElement;

/**
 * The element class. Define it under another tag with `customElements.define("my-hud", GriddlePlayer)` if you need to.
 *
 * @example
 * const el = document.createElement("griddle-player");
 * el.setAttribute("src", "hud.grdb");
 * document.body.append(el);
 * const player = await el.whenReady();
 */
export class GriddlePlayer extends Base {
  static readonly observedAttributes: readonly string[] = [...REMOUNT, "autoplay"];

  #root: ShadowRoot | null = null;
  #stage: HTMLElement | null = null;
  #player: Player | null = null;
  #abort: AbortController | null = null;
  #generation = 0;
  #pending = false;
  #observer: MutationObserver | null = null;
  #ready: { promise: Promise<Player>; resolve: (p: Player) => void; reject: (e: unknown) => void } | null = null;
  #bundle: GriddleBundle | null = null;
  #scripts: ScriptModules | undefined;

  /** The running player, or `null` before it is ready and after an error. */
  get player(): Player | null {
    return this.#player;
  }

  /** Give a compiled bundle directly instead of `src`. */
  get bundle(): GriddleBundle | null {
    return this.#bundle;
  }
  set bundle(value: GriddleBundle | null) {
    this.#bundle = value;
    this.#schedule();
  }

  /** Script modules for `.grd` source, by the specifier written in `script "..."`. */
  get scripts(): ScriptModules | undefined {
    return this.#scripts;
  }
  set scripts(value: ScriptModules | undefined) {
    this.#scripts = value;
    this.#schedule();
  }

  /** Resolves with the player once it runs (immediately when it already does). Rejects when mounting fails. */
  whenReady(): Promise<Player> {
    if (this.#player !== null) return Promise.resolve(this.#player);
    if (this.#ready === null) {
      let resolve!: (p: Player) => void;
      let reject!: (e: unknown) => void;
      const promise = new Promise<Player>((a, b) => {
        resolve = a;
        reject = b;
      });
      // A caller that never asks must not cause an unhandled rejection.
      promise.catch(() => undefined);
      this.#ready = { promise, resolve, reject };
    }
    return this.#ready.promise;
  }

  connectedCallback(): void {
    if (this.#root === null) {
      this.#root = this.attachShadow({ mode: "open" });
      const style = this.ownerDocument.createElement("style");
      style.textContent = STYLE;
      const stage = this.ownerDocument.createElement("div");
      stage.className = "stage";
      stage.setAttribute("part", "stage");
      this.#root.append(style, stage);
      this.#stage = stage;
    }
    if (typeof MutationObserver === "function" && this.#observer === null) {
      this.#observer = new MutationObserver((records) => this.#onDataChange(records));
      this.#observer.observe(this, { attributes: true });
    }
    this.#schedule();
  }

  disconnectedCallback(): void {
    this.#observer?.disconnect();
    this.#observer = null;
    this.#teardown();
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (name === "autoplay") {
      const on = value !== "false";
      if (this.#player !== null) {
        if (on) this.#player.play();
        else this.#player.pause();
      }
      return;
    }
    this.#schedule();
  }

  /** Changes made in the same turn (several attributes set in a row) cause one mount. */
  #schedule(): void {
    if (!this.isConnected || this.#pending) return;
    this.#pending = true;
    queueMicrotask(() => {
      this.#pending = false;
      if (this.isConnected) void this.#mount();
    });
  }

  #teardown(): void {
    this.#generation++;
    this.#abort?.abort();
    this.#abort = null;
    this.#player?.destroy();
    this.#player = null;
  }

  #options(): MountOptions {
    const o: MountOptions = {};
    const artboard = this.getAttribute("artboard");
    if (artboard !== null && artboard !== "") o.artboard = artboard;
    const backend = this.getAttribute("backend");
    if (backend !== null && (BACKENDS as readonly string[]).includes(backend)) o.backend = backend as (typeof BACKENDS)[number];
    const fit = this.getAttribute("fit");
    if (fit !== null && (FIT_MODES as readonly string[]).includes(fit)) o.fit = fit as FitMode;
    const scale = Number(this.getAttribute("scale"));
    if (this.hasAttribute("scale") && Number.isFinite(scale)) o.scale = scale;
    o.autoplay = this.getAttribute("autoplay") !== "false";
    if (this.getAttribute("a11y") === "off") o.a11y = false;
    if (this.#scripts !== undefined) o.scripts = this.#scripts;
    const data = this.#dataAttributes();
    if (data !== null) o.data = data;
    return o;
  }

  /** The `data-*` attributes as `{ player: { hp: "50" } }` (names are matched to the view models once they exist). */
  #dataAttributes(): Record<string, Record<string, string>> | null {
    let data: Record<string, Record<string, string>> | null = null;
    for (const attr of Array.from(this.attributes)) {
      const parsed = parseDataAttribute(attr.name);
      if (parsed === null) continue;
      data ??= Object.create(null) as Record<string, Record<string, string>>;
      (data[parsed.view] ??= Object.create(null) as Record<string, string>)[parsed.prop] = attr.value;
    }
    return data;
  }

  #onDataChange(records: MutationRecord[]): void {
    if (this.#player === null) return;
    const changed: Record<string, Record<string, string>> = Object.create(null) as Record<string, Record<string, string>>;
    let any = false;
    for (const r of records) {
      const parsed = r.attributeName === null ? null : parseDataAttribute(r.attributeName);
      if (parsed === null || !this.hasAttribute(r.attributeName!)) continue;
      (changed[parsed.view] ??= Object.create(null) as Record<string, string>)[parsed.prop] = this.getAttribute(r.attributeName!)!;
      any = true;
    }
    if (any) this.#player.setData(changed);
  }

  #fire<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }));
  }

  async #mount(): Promise<void> {
    const stage = this.#stage;
    if (stage === null) return;
    this.#teardown();
    const generation = this.#generation;
    const source: string | GriddleBundle | null = this.#bundle ?? this.getAttribute("src");
    if (source === null || source === "") return;
    const abort = new AbortController();
    this.#abort = abort;
    const result = await tryMount(stage, source, { ...this.#options(), signal: abort.signal });
    if (generation !== this.#generation) {
      if (result.ok) result.player.destroy();
      return;
    }
    if (!result.ok) {
      this.#report(result.diagnostics);
      return;
    }
    const player = result.player;
    this.#player = player;
    player.on("state", (e) => this.#fire("griddle-state", e));
    player.on("event", (name, payload) => this.#fire("griddle-event", { name, payload }));
    this.#fire("griddle-ready", { player });
    this.#ready?.resolve(player);
    this.#ready = null;
  }

  #report(diagnostics: readonly Diagnostic[]): void {
    this.#fire("griddle-error", { diagnostics });
    this.#ready?.reject(new Error(diagnostics[0]?.message ?? "mount failed"));
    this.#ready = null;
  }
}

/**
 * Defines `<griddle-player>` when it is not defined yet. Importing this module calls it.
 *
 * @example
 * defineGriddlePlayer("my-hud");
 */
export function defineGriddlePlayer(tag = "griddle-player"): void {
  if (typeof customElements !== "undefined" && customElements.get(tag) === undefined) customElements.define(tag, GriddlePlayer);
}

defineGriddlePlayer();
