/**
 * The color vision modes of the stage's preview. A tiny module on its own so the space bar and the stage model can name the modes
 * without loading the simulation (`colorblind.ts`, which only loads when a mode other than normal vision is chosen).
 */

/** What to simulate. */
export type VisionMode = "none" | "protanopia" | "deuteranopia" | "tritanopia";

/** Every mode, in menu order. */
export const VISION_MODES: readonly VisionMode[] = ["none", "protanopia", "deuteranopia", "tritanopia"];

/** What each mode is called in the menu, with what it simulates. */
export const VISION_LABELS: Readonly<Record<VisionMode, string>> = {
  none: "normal vision",
  protanopia: "protanopia (no red cones)",
  deuteranopia: "deuteranopia (no green cones)",
  tritanopia: "tritanopia (no blue cones)",
};