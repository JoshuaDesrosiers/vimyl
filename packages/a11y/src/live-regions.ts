/**
 * The two shared live regions (polite and assertive).
 *
 * Screen readers read a live region when its text changes. Announcements are queued and written once per frame, so
 * several announcements in one frame are read as one message instead of the last one winning. Announcing the same
 * text twice in a row still works: the text alternates with a trailing no-break space, which is a change the reader
 * notices and does not read.
 */
import { applyMirrorStyle, type DocumentLike, type ElementLike } from "./dom";

/** How urgently a message is read: after the current speech, or at once. */
export type Politeness = "polite" | "assertive";

/**
 * The live regions of one mirror container.
 *
 * @example
 * const live = new LiveRegions(document, container);
 * live.announce("Paused", "polite");
 * live.flush(); // once per frame
 */
export class LiveRegions {
  /** `role="status"`, `aria-live="polite"`. */
  readonly polite: ElementLike;
  /** `role="alert"`, `aria-live="assertive"`. */
  readonly assertive: ElementLike;
  /** Messages written so far, for tests and diagnostics. */
  written = 0;

  readonly #queues: [string[], string[]] = [[], []];
  readonly #last: [string, string] = ["", ""];
  readonly #flip: [boolean, boolean] = [false, false];
  #pending = 0;

  constructor(doc: DocumentLike, container: ElementLike) {
    this.polite = this.#make(doc, container, "status", "polite");
    this.assertive = this.#make(doc, container, "alert", "assertive");
  }

  /**
   * Queues a message. It is written to the region by the next {@link flush}. Empty text is ignored.
   *
   * @example
   * live.announce("Score 120", "polite");
   */
  announce(text: string, politeness: Politeness = "polite"): void {
    if (text.length === 0) return;
    this.#queues[politeness === "assertive" ? 1 : 0].push(text);
    this.#pending++;
  }

  /** Writes the queued messages. Does nothing, and allocates nothing, when none are queued. */
  flush(): void {
    if (this.#pending === 0) return;
    this.#pending = 0;
    this.#write(0, this.polite);
    this.#write(1, this.assertive);
  }

  /** Removes the regions from the page. */
  dispose(): void {
    this.polite.remove();
    this.assertive.remove();
    this.#queues[0].length = 0;
    this.#queues[1].length = 0;
    this.#pending = 0;
  }

  #write(which: 0 | 1, region: ElementLike): void {
    const q = this.#queues[which];
    if (q.length === 0) return;
    let text = q.length === 1 ? q[0]! : q.join(". ");
    q.length = 0;
    this.#flip[which] = text === this.#last[which] ? !this.#flip[which] : false;
    this.#last[which] = text;
    if (this.#flip[which]) text += "\u00a0";
    region.textContent = text;
    this.written++;
  }

  #make(doc: DocumentLike, container: ElementLike, role: string, live: string): ElementLike {
    const el = doc.createElement("div");
    applyMirrorStyle(el.style, false);
    el.style.width = "1px";
    el.style.height = "1px";
    el.style.left = "0";
    el.style.top = "0";
    el.setAttribute("role", role);
    el.setAttribute("aria-live", live);
    el.setAttribute("aria-atomic", "true");
    el.className = `griddle-live griddle-live-${live}`;
    container.append(el);
    return el;
  }
}
