/**
 * @griddle/a11y: accessibility for Griddle content.
 *
 * - `Accessible` component and the DOM mirror (`Mirror`): real elements, positioned over the pixels, with live ARIA values
 *   and debounced live-region announcements.
 * - Focus: `NodeInputs` (hovered, pressed, focused, shared by pointer and assistive technology) and the focus ring drawn
 *   after post-processing (`FocusRingBackend`).
 * - Motion and flash safety: `FlashGuard` and `ReducedMotion` (from `@griddle/fx`) plus `BlinkGuard` for blink timelines.
 * - Game settings: `A11ySettings` (remap, game speed, high contrast, hold-to-toggle, pause on blur), persisted per game.
 * - Canvas semantics: role, label and help text.
 *
 * `attachA11y` wires all of it to a scene, a canvas and a backend.
 *
 * @example
 * import { attachA11y } from "@griddle/a11y";
 *
 * const a11y = attachA11y({ scene, assets, backend, canvas, gameId: "ghost-hud", label: "Ghost HUD" });
 * scene.advance(dt);
 * a11y.update();
 * renderer.render(a11y.backend, scene, fx.passes(), scale);
 */

export { A11y, attachA11y } from "./a11y";
export type { A11yEvents, A11yOptions } from "./a11y";
export { ANNOUNCE_MODES, Accessible, Members, ROLES, isInteractive, membersOf } from "./accessible";
export type { AnnounceMode, Role } from "./accessible";
export { BlinkGuard } from "./blink-guard";
export { CanvasSemantics, artboardLabel, hasInput } from "./canvas";
export { contrastRatio, lightness, lightnessOfLuminance, luminanceOfLightness, relativeLuminance } from "./contrast";
export { applyMirrorStyle, browserCanvas, browserDocument, browserPage } from "./dom";
export type { CanvasLike, DocumentLike, ElementLike, EventLike, PageLike, StyleLike, VisibilityTarget } from "./dom";
export { RING_RECHECK_MS, RING_WIDTH, FocusRing, FocusRingBackend } from "./focus-ring";
export { highContrastPreset, hex, minLightnessGap, spreadLightness } from "./high-contrast";
export { holdToToggleTarget } from "./hold-toggle";
export type { ToggleTarget } from "./hold-toggle";
export { LiveRegions } from "./live-regions";
export type { Politeness } from "./live-regions";
export { ANNOUNCE_GAP_MS, HIDE_DELAY_MS, Mirror } from "./mirror";
export type { MirrorSink, MirrorView } from "./mirror";
export { INPUT, NodeInputs } from "./node-inputs";
export type { InputListener } from "./node-inputs";
export { PauseOnBlur } from "./pause";
export type { PauseHost } from "./pause";
export { NodeRects } from "./rect";
export { A11Y_COMPONENTS, a11yComponents, registerA11y } from "./register";
export { captureBinding } from "./remap";
export type { Capture, CaptureOptions } from "./remap";
export { A11ySettings, DEFAULT_SETTINGS, GAME_SPEED_MAX, GAME_SPEED_MIN, defaultStorage, sanitizeAxis, sanitizeBinding } from "./settings";
export type { SettingKey, SettingsData, StorageLike } from "./settings";

// The flash and motion guards live in @griddle/fx (the components that flash use them); a11y exposes the same ones.
export { FlashGuard, SCREEN, ReducedMotion } from "@griddle/fx";
export type { MotionSetting } from "@griddle/fx";
