/**
 * Tools that act on a running world: changing its settings, hashing its state.
 *
 * They are functions, not methods of `PhysicsWorld`, so a game that never calls them does not ship them.
 */
import { resolveLayers, type WorldSettings } from "./settings";
import type { PhysicsWorld } from "./world";

/**
 * Changes the world settings while it runs. Gravity and rate apply at once. A different scale
 * or layer list rebuilds every body, collider and joint from the components (their node
 * positions and velocities are kept), because every Rapier object was built in the old units.
 * The Rapier build (`deterministic`) cannot change once the world exists.
 *
 * @example
 * configure(world, { gravityY: 150 });
 */
export function configure(world: PhysicsWorld, next: Partial<WorldSettings>): void {
  const old = world.settings;
  const s: WorldSettings = {
    ...old,
    ...next,
    layers: next.layers === undefined ? old.layers : resolveLayers(next.layers),
    deterministic: old.deterministic,
  };
  world.settings = s;
  world.world.gravity = { x: s.gravityX / s.scale, y: s.gravityY / s.scale };
  world.world.timestep = 1 / s.rate;
  const layersChanged = s.layers.length !== old.layers.length || s.layers.some((n, i) => n !== old.layers[i]);
  if (s.scale !== old.scale || layersChanged) world.rebuild();
}

const HASH_F32 = new Float32Array(1);
const HASH_U32 = new Uint32Array(HASH_F32.buffer);

/**
 * A hash of the state of every active body: position, velocity and rotation, bit for bit. Two
 * runs that fed the same inputs to the same scene have the same hash at every step when the
 * world is deterministic. Replays and tests compare it.
 *
 * @example
 * const h = stateHash(world);
 */
export function stateHash(world: PhysicsWorld): number {
  const t = { x: 0, y: 0 };
  const v = { x: 0, y: 0 };
  let h = 0x811c9dc5;
  for (const rb of world.bodies.items) {
    const b = rb.__rb;
    if (b === null) continue;
    b.translation(t);
    b.linvel(v);
    for (let k = 0; k < 5; k++) {
      HASH_F32[0] = k === 0 ? t.x : k === 1 ? t.y : k === 2 ? v.x : k === 3 ? v.y : b.rotation();
      h = Math.imul(h ^ HASH_U32[0]!, 0x01000193);
    }
  }
  return h >>> 0;
}
