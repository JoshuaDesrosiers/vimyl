/**
 * The lazily loaded parts of the player and the cache that shares them.
 *
 * Every optional piece is reached through a literal `import()` here and nowhere else, so a bundler splits each into a chunk
 * of its own: a scene that uses `HitFlash` and nothing else downloads `HitFlash` (and the effect state it needs), not
 * the other eleven effects; a scene without physics components never asks for the physics chunk, and the Rapier wasm
 * behind it is a separate chunk again (`@griddle/physics` loads it).
 *
 * `chunk(key, load)` remembers the promise per key for the life of the page, so any number of players share one load, and
 * forgets a failure so the next player may try again.
 */
type Module = Readonly<Record<string, unknown>>;
type Loader = () => Promise<Module>;

const cache = new Map<string, Promise<Module>>();
let requested = 0;

/**
 * Loads a chunk once per page. `requested` counts calls that really started a load, which is what tests read.
 *
 * @example
 * const mod = await chunk("fx/hit-flash", () => import("@griddle/fx/hit-flash"));
 */
export function chunk(key: string, load: Loader): Promise<Module> {
  const known = cache.get(key);
  if (known !== undefined) return known;
  requested++;
  const p = load().then(
    (m) => m,
    (e: unknown) => {
      cache.delete(key);
      throw e;
    },
  );
  cache.set(key, p);
  return p;
}

/** Number of chunk loads started so far (a page-wide counter, for tests). */
export function chunksRequested(): number {
  return requested;
}

/** Forgets every cached chunk. For tests. */
export function resetChunks(): void {
  cache.clear();
  requested = 0;
}

/** The loader of one `@griddle/fx` component, by `.grd` type name. */
export const FX_CHUNKS: Readonly<Record<string, Loader>> = {
  HitFlash: () => import("@griddle/fx/hit-flash"),
  ParticleBurst: () => import("@griddle/fx/particle-burst"),
  DamageTrail: () => import("@griddle/fx/damage-trail"),
  Lifetime: () => import("@griddle/fx/lifetime"),
  SineMotion: () => import("@griddle/fx/sine-motion"),
  Camera: () => import("@griddle/fx/camera"),
  CameraFollow: () => import("@griddle/fx/camera-follow"),
  CameraShake: () => import("@griddle/fx/camera-shake"),
  Scanlines: () => import("@griddle/fx/scanlines"),
  DitherVignette: () => import("@griddle/fx/dither-vignette"),
  PaletteLock: () => import("@griddle/fx/palette-lock"),
  Outline: () => import("@griddle/fx/outline"),
};

/** The loader of one `@griddle/physics` component, by `.grd` type name. */
export const PHYSICS_CHUNKS: Readonly<Record<string, Loader>> = {
  RigidBody: () => import("@griddle/physics/rigid-body"),
  BoxCollider: () => import("@griddle/physics/box-collider"),
  CircleCollider: () => import("@griddle/physics/circle-collider"),
  CapsuleCollider: () => import("@griddle/physics/capsule-collider"),
  FixedJoint: () => import("@griddle/physics/fixed-joint"),
  RevoluteJoint: () => import("@griddle/physics/revolute-joint"),
  PrismaticJoint: () => import("@griddle/physics/prismatic-joint"),
  RopeJoint: () => import("@griddle/physics/rope-joint"),
  KinematicMover: () => import("@griddle/physics/kinematic-mover"),
};

/** Where a built-in component lives: its chunk key and loader. */
export function builtinLoader(type: string): { key: string; load: Loader } | null {
  const fx = FX_CHUNKS[type];
  if (fx !== undefined) return { key: `fx/${type}`, load: fx };
  const physics = PHYSICS_CHUNKS[type];
  if (physics !== undefined) return { key: `physics/${type}`, load: physics };
  if (type === "Accessible") return { key: "a11y/accessible", load: () => import("@griddle/a11y/accessible") };
  return null;
}

/** The effect state (`fxOf`): binds the effects to the renderer and lists the post passes. */
export const loadFxState = (): Promise<Module> => chunk("fx/state", () => import("@griddle/fx/state"));
/** `loadSceneWithPhysics`: the part of the physics package that loads Rapier and attaches the world. */
export const loadPhysics = (): Promise<Module> => chunk("physics/load", () => import("@griddle/physics/load"));
/** `attachA11y`. */
export const loadA11y = (): Promise<Module> => chunk("a11y/attach", () => import("@griddle/a11y/attach"));
/** `browserCanvas`, the adapter between a real canvas element and the a11y package's `CanvasLike`. */
export const loadA11yDom = (): Promise<Module> => chunk("a11y/dom", () => import("@griddle/a11y/dom"));
/** The development path: parser, validator, asset builder. Never loaded for a precompiled bundle. */
export const loadSourceCompiler = (): Promise<Module> => chunk("source", () => import("./source"));
