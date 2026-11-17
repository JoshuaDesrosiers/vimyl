/**
 * Lazy loading of Rapier.
 *
 * `@dimforge/rapier2d-compat` embeds its wasm, so it needs no bundler wasm setup and no
 * SharedArrayBuffer, COOP or COEP (itch.io, iframes, Notion embeds). The package is only ever
 * reached through a dynamic `import()`, which bundlers split into its own chunk: a scene
 * without physics components never downloads it, and nothing outside this file imports Rapier
 * as a value.
 */
import type { Scene } from "@griddle/core";
import { ZERO_SPAN } from "@griddle/lang";

/** The Rapier module (the standard and the deterministic builds have the same API). */
export type Rapier = typeof import("@dimforge/rapier2d-compat");

/** Loads and initializes a Rapier build. Replace it to host the wasm yourself or to test a failure. */
export type RapierLoader = (deterministic: boolean) => Promise<Rapier>;

/** Options of {@link ensurePhysics}. */
export interface EnsureOptions {
  /** Use `@dimforge/rapier2d-deterministic-compat`: bit-identical results on every platform, for replays. */
  deterministic?: boolean;
  /** A replacement for the built-in `import()`. Its result is cached like the default. */
  loader?: RapierLoader;
}

/** What the default loader does. The two `import()` calls are the only places Rapier is named as a module. */
async function importRapier(deterministic: boolean): Promise<Rapier> {
  const mod = (deterministic
    ? await import("@dimforge/rapier2d-deterministic-compat")
    : await import("@dimforge/rapier2d-compat")) as unknown as Rapier;
  await mod.init();
  return mod;
}

const loading: [Promise<Rapier> | null, Promise<Rapier> | null] = [null, null];
const loaded: [Rapier | null, Rapier | null] = [null, null];

/**
 * Loads Rapier (once per build, shared by every scene on the page) and resolves with the module.
 * A failed load is not remembered, so a later call can retry.
 *
 * @example
 * const rapier = await ensurePhysics();
 * const world = new rapier.World({ x: 0, y: 18.75 });
 */
export function ensurePhysics(options: EnsureOptions = {}): Promise<Rapier> {
  const i = options.deterministic === true ? 1 : 0;
  const existing = loading[i];
  if (existing !== null) return existing;
  const load = (options.loader ?? importRapier)(i === 1);
  const p = load.then(
    (r) => {
      loaded[i] = r;
      return r;
    },
    (e: unknown) => {
      loading[i] = null;
      throw e;
    },
  );
  loading[i] = p;
  return p;
}

/**
 * True once the given build of Rapier has finished loading in this page. Scenes without physics
 * components keep this `false`: the wasm is never fetched.
 *
 * @example
 * if (!isPhysicsLoaded()) console.log("no wasm downloaded");
 */
export function isPhysicsLoaded(deterministic = false): boolean {
  return loaded[deterministic ? 1 : 0] !== null;
}

/** Forgets loaded builds so the next `ensurePhysics` loads again. For tests. */
export function resetPhysicsLoader(): void {
  loading[0] = loading[1] = null;
  loaded[0] = loaded[1] = null;
}

/**
 * Loads Rapier for a scene and reports a `physics/load-failed` diagnostic instead of throwing,
 * so a failed download leaves the scene running without physics.
 *
 * @example
 * const rapier = await loadOrReport(scene, { deterministic: false });
 * if (rapier !== null) attachPhysics(scene, rapier);
 */
export async function loadOrReport(scene: Scene, options: EnsureOptions = {}): Promise<Rapier | null> {
  try {
    return await ensurePhysics(options);
  } catch (e) {
    scene.report({
      severity: "error",
      code: "physics/load-failed",
      message: `the physics engine could not be loaded: ${e instanceof Error ? e.message : String(e)}`,
      span: ZERO_SPAN,
      hint: "the scene runs without physics; check the network and that the physics chunk is served",
    });
    return null;
  }
}
