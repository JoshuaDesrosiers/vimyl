/**
 * Pause on blur: a game that is not being looked at should not keep running.
 *
 * `PauseOnBlur` pauses its host when the window loses focus or the page becomes hidden, and resumes it when the player
 * comes back, but only if it was the one that paused it (a player who paused on purpose stays paused). The setting
 * `pauseOnBlur` is the opt-out: with it off nothing is paused by focus changes.
 */
import type { PageLike } from "./dom";
import type { A11ySettings } from "./settings";

/** What can be paused: the player's loop. */
export interface PauseHost {
  /** True while paused, for any reason. */
  readonly paused: boolean;
  pause(): void;
  resume(): void;
}

/**
 * Watches `blur`, `focus` and `visibilitychange`.
 *
 * @example
 * const watcher = new PauseOnBlur(browserPage()!, settings, player, (text) => live.announce(text));
 */
export class PauseOnBlur {
  #auto = false;
  readonly #stops: (() => void)[] = [];

  constructor(
    readonly page: PageLike,
    readonly settings: Pick<A11ySettings, "pauseOnBlur" | "subscribe">,
    readonly host: PauseHost,
    readonly say: (text: string) => void = () => undefined,
  ) {
    const pause = (): void => this.#pause();
    const resume = (): void => this.#resume();
    const visibility = (): void => (page.document.hidden ? this.#pause() : this.#resume());
    page.window.addEventListener("blur", pause);
    page.window.addEventListener("focus", resume);
    page.document.addEventListener("visibilitychange", visibility);
    this.#stops.push(
      () => page.window.removeEventListener("blur", pause),
      () => page.window.removeEventListener("focus", resume),
      () => page.document.removeEventListener("visibilitychange", visibility),
      settings.subscribe((key) => {
        if (key === "pauseOnBlur" && !settings.pauseOnBlur && this.#auto) this.#resume(true);
      }),
    );
  }

  /** True while this watcher is the reason the host is paused. */
  get autoPaused(): boolean {
    return this.#auto;
  }

  /** Stops listening. Does not resume the host. */
  dispose(): void {
    for (const stop of this.#stops) stop();
    this.#stops.length = 0;
  }

  #pause(): void {
    if (!this.settings.pauseOnBlur || this.#auto || this.host.paused) return;
    this.#auto = true;
    this.host.pause();
    this.say("Paused");
  }

  #resume(force = false): void {
    if (!this.#auto || (!force && this.page.document.hidden)) return;
    this.#auto = false;
    this.host.resume();
    this.say("Resumed");
  }
}
