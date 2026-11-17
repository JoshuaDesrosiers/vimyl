/**
 * Loading a scene together with its physics.
 *
 * `loadSceneWithPhysics` is `loadScene` plus the lazy part: it loads Rapier only when the file
 * uses physics components, awaits it before the scene is handed back (so before the first
 * `fixedUpdate`), and turns a failed load into a diagnostic and a scene that runs without physics.
 */
import { loadScene, type LoadOptions, type LoadResult } from "@griddle/core";
import type { FileNode } from "@griddle/lang";
import { loadOrReport, type RapierLoader } from "./loader";
import type { WorldSettings } from "./settings";
import { physicsSettingsOf, usesPhysics } from "./uses";
import { attachPhysics, type PhysicsWorld } from "./world";

/** Options of {@link loadSceneWithPhysics}. */
export interface PhysicsLoadOptions extends LoadOptions {
  /** Overrides of the artboard's `physics { }` settings. */
  settings?: Partial<WorldSettings>;
  /** Replaces the `import()` of Rapier (host the wasm yourself, or test a failing load). */
  loader?: RapierLoader;
  /** Load Rapier even when no component in the file needs it, for scripts that add bodies at run time. */
  force?: boolean;
}

/** What {@link loadSceneWithPhysics} returns. `physics` is `null` when the scene has none or it failed to load. */
export interface PhysicsLoadResult extends LoadResult {
  physics: PhysicsWorld | null;
}

/**
 * Builds a scene and, when the file uses physics, its Rapier world.
 *
 * @example
 * const { file } = parse(source);
 * const { scene, physics, diagnostics } = await loadSceneWithPhysics(file, { registry });
 * scene.advance(1 / 60);
 */
export async function loadSceneWithPhysics(file: FileNode, options: PhysicsLoadOptions): Promise<PhysicsLoadResult> {
  const result = loadScene(file, options);
  const settings = physicsSettingsOf(file, options.artboard, options.settings);
  if (options.force !== true && !usesPhysics(file, options.artboard)) return { ...result, physics: null };
  const rapier = await loadOrReport(result.scene, {
    deterministic: settings.deterministic,
    ...(options.loader === undefined ? {} : { loader: options.loader }),
  });
  const physics = rapier === null ? null : attachPhysics(result.scene, rapier, settings);
  return { scene: result.scene, diagnostics: result.scene.diagnostics.slice(), physics };
}
