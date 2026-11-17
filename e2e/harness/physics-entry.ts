/**
 * Browser side of the physics e2e tests. `e2e/physics.spec.ts` bundles this file with esbuild
 * (with code splitting, so Rapier lands in chunks of its own), serves it from memory and calls
 * `window.griddlePhysics` through `page.evaluate`.
 *
 * Everything returned is JSON.
 */
import { ComponentRegistry, mulberry32, setRandomSource } from "../../packages/core/src/index";
import { parse } from "../../packages/lang/src/index";
import { loadSceneWithPhysics, physicsComponents, stateHash } from "../../packages/physics/src/index";

/** What `run` does besides loading the scene. */
export interface PhysicsRunOptions {
  /** Fixed frames to advance. Default 120. */
  frames?: number;
  /** Node ids whose positions are reported. */
  ids?: string[];
  /** Give `id` a velocity (px/s) before the first frame. */
  velocity?: { id: string; x: number; y: number };
}

/** Result of `run`. */
export interface PhysicsRunResult {
  /** A world was created. */
  physics: boolean;
  /** The Rapier build it uses. */
  deterministic: boolean;
  bodies: number;
  positions: Record<string, [number, number]>;
  /** `Math.round` of the positions: the pixels that would be drawn. */
  pixels: Record<string, [number, number]>;
  diagnostics: string[];
  hash: number;
  /** The page's own isolation state, to show physics needs neither. */
  crossOriginIsolated: boolean;
  sharedArrayBuffer: string;
}

async function run(source: string, options: PhysicsRunOptions = {}): Promise<PhysicsRunResult> {
  setRandomSource(mulberry32(1));
  const registry = new ComponentRegistry();
  registry.registerModule(physicsComponents, { source: "builtin" });
  const { file } = parse(source);
  const { scene, physics, diagnostics } = await loadSceneWithPhysics(file, { registry });
  if (options.velocity !== undefined) {
    const body = scene.find(options.velocity.id)?.components.find((c) => c.__info.name === "RigidBody") as unknown as { velocity: { x: number; y: number } } | undefined;
    if (body !== undefined) {
      body.velocity.x = options.velocity.x;
      body.velocity.y = options.velocity.y;
    }
  }
  for (let i = 0; i < (options.frames ?? 120); i++) scene.advance(1 / 60);
  const positions: Record<string, [number, number]> = {};
  const pixels: Record<string, [number, number]> = {};
  for (const id of options.ids ?? []) {
    const n = scene.find(id);
    if (n === null) continue;
    positions[id] = [n.x, n.y];
    pixels[id] = [Math.round(n.x), Math.round(n.y)];
  }
  const result: PhysicsRunResult = {
    physics: physics !== null,
    deterministic: physics?.settings.deterministic ?? false,
    bodies: physics?.bodyCount ?? 0,
    positions,
    pixels,
    diagnostics: [...diagnostics, ...scene.diagnostics].map((d) => d.code),
    hash: physics === null ? 0 : stateHash(physics),
    crossOriginIsolated: window.crossOriginIsolated,
    sharedArrayBuffer: typeof SharedArrayBuffer,
  };
  physics?.dispose();
  return result;
}

declare global {
  interface Window {
    griddlePhysics: { run: typeof run };
  }
}

window.griddlePhysics = { run };
