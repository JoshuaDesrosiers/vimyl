import { signal } from "@preact/signals-react";

/**
 * The text of the polite live region in the status bar. Save, play and stop, state changes and errors go through
 * `announce`, so a screen reader hears them without a focus change.
 */
export const liveMessage = signal("");

let flip = false;

/**
 * Announces `message` politely. The same message twice in a row is still announced: a zero-width space is added
 * to every other one so the region's text really changes.
 *
 * @example
 * announce("Saved hud.grd");
 */
export function announce(message: string): void {
  flip = !flip;
  liveMessage.value = flip ? message : `${message}\u200b`;
}
