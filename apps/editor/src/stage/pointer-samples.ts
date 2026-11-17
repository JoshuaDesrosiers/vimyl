/**
 * Pointer samples. A browser may fold several pointer movements into one `pointermove` event (it fires at the frame rate, the
 * hardware samples faster). `getCoalescedEvents()` returns the folded ones. A stroke wants all of them: each is a point the pencil
 * passed through, and Bresenham fills in between. Not every browser has the method, so it is feature-detected.
 */

/** The fields of a pointer event the stage reads. */
export interface SampleLike {
  clientX: number;
  clientY: number;
}

/** A pointer event that may carry coalesced events. */
export interface CoalescingEvent extends SampleLike {
  getCoalescedEvents?: () => readonly SampleLike[];
}

/**
 * The positions a `pointermove` stands for, oldest first: its coalesced events when it has more than one, else the event itself.
 *
 * @example
 * for (const s of pointerSamples(event)) stage.pointerMove(toStage(s));
 */
export function pointerSamples(e: CoalescingEvent): readonly SampleLike[] {
  if (typeof e.getCoalescedEvents === "function") {
    const batch = e.getCoalescedEvents();
    if (batch.length > 1) return batch;
  }
  return [e];
}
