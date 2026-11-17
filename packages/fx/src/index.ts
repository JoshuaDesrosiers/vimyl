/**
 * @griddle/fx: effects, behaviours, cameras and post-processing for Griddle.
 *
 * Effects: `HitFlash`, `ParticleBurst`, `DamageTrail`. Behaviours: `Lifetime`, `SineMotion`. Cameras: `Camera`,
 * `CameraFollow`, `CameraShake`. Post-processing: `Scanlines`, `DitherVignette`, `PaletteLock`, `Outline`. All are
 * ordinary `@field` components. `FlashGuard` and `ReducedMotion` keep them inside the accessibility rules
 * (no region flashes more than three times a second; shake, blinking and flashing stop under `prefers-reduced-motion`).
 *
 * @example
 * import { fxOf, HitFlash } from "@griddle/fx";
 *
 * const fx = fxOf(scene).bind(renderer);     // once, where the renderer is made
 * renderer.render(backend, scene, fx.passes(), scale); // every frame
 * this.get(HitFlash)?.play();                // in a script
 */

export { HitFlash, MAX_FLASH_FRAMES } from "./hit-flash";
export { ParticleBurst } from "./particle-burst";
export { DamageTrail } from "./damage-trail";
export { BLINK_PHASE_MS, Lifetime } from "./lifetime";
export { SineMotion } from "./sine-motion";
export { Camera } from "./camera";
export { CameraFollow } from "./camera-follow";
export { CameraShake } from "./camera-shake";
export { Scanlines } from "./scanlines";
export { DitherVignette } from "./dither-vignette";
export { PALETTE_LOCK_OPTIONS, PaletteLock } from "./palette-lock";
export { Outline } from "./outline";
export { PostEffect } from "./post-effect";

export { SCREEN, FlashGuard } from "./flash-guard";
export { REDUCED_MOTION_QUERY, ReducedMotion, setSharedReducedMotion, sharedReducedMotion } from "./reduced-motion";
export type { MatchMedia, MediaQueryLike, MotionSetting } from "./reduced-motion";
export { INITIAL_CAPACITY, ParticlePool } from "./particles";
export { Rng } from "./rng";
export { PARTICLE_STEP, FxState, fxOf } from "./state";
export type { CameraLike, PassContext } from "./state";
export { locate } from "./locate";
export { CameraTarget, renderCameraTargets } from "./camera-target";
export { FX_COMPONENTS, fxComponents, registerFx } from "./register";

/** Every diagnostic code this package reports. A test keeps this list and the emitting code in sync. */
export const FX_DIAGNOSTIC_CODES = ["fx/unknown-color", "fx/unknown-palette"] as const;

