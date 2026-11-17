/**
 * @griddle/runtime: the Griddle player.
 *
 * `mount()` runs a project on a canvas: it loads a `.grd` file or a precompiled bundle, picks WebGL2 or Canvas2D, imports
 * physics, effects, scripts and accessibility only when the scene uses them, and returns a small imperative API. The
 * `<griddle-player>` element (`@griddle/runtime/element`) and `@griddle/react`'s `<Griddle />` are built on it.
 *
 * @example
 * import { mount } from "@griddle/runtime";
 *
 * const player = await mount(document.getElementById("hud")!, "./hud.grdb", { artboard: "Hud" });
 * player.data("Player").hp = 50;
 * player.fire("Player.isHurt");
 * player.on("state", ({ machine, state }) => console.log(machine, state));
 */

export { mount, tryMount, applyData, MountError, Player, CONTEXT_GRACE_MS } from "./player";
export type { A11yMountOptions, MountOptions, MountResult, PlayerEvents, ViewModelTypes } from "./player";
export { load, looksLikeSource } from "./load";
export type { LoadInput, LoadOptions, LoadResult } from "./load";
export { BUNDLE_VERSION, checkBundle, decodeBundle, encodeBundle, isBundleBytes, zeroSpans } from "./bundle";
export type { ArtboardInfo, ArtboardUses, BundleResult, GriddleBundle } from "./bundle";
export { decodeContainer, encodeContainer } from "./container";
export type { Decoded } from "./container";
export { FIT_MODES, planFit } from "./fit";
export type { FitMode, FitPlan } from "./fit";
export { boxOf, browserHost, splitTarget } from "./host";
export type { BackendHooks, PlayerHost } from "./host";
export { FX_CHUNKS, PHYSICS_CHUNKS, chunk, chunksRequested, resetChunks } from "./chunks";
export type { ScriptModules } from "./source";
export type { Diagnostic } from "@griddle/lang";

/** Every diagnostic code this package reports. A test keeps this list and the emitting code in sync. */
export const RUNTIME_DIAGNOSTIC_CODES = [
  "runtime/bundle-format",
  "runtime/bundle-version",
  "runtime/bundle-corrupt",
  "runtime/bundle-endian",
  "runtime/load-failed",
  "runtime/no-artboard",
  "runtime/unknown-artboard",
  "runtime/script-missing",
  "runtime/script-failed",
  "runtime/chunk-failed",
  "runtime/unknown-data",
  "runtime/canvas-reused",
  "runtime/context-lost",
  "runtime/backend-unavailable",
  "runtime/aborted",
  "runtime/mount-failed",
] as const;
