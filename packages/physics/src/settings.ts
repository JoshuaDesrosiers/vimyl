/**
 * Physics world settings and unit conversion.
 *
 * Everything an author writes is in pixels. Rapier works in meters, so the adapter converts at
 * the boundary and nowhere else: `px / scale` going in, `m * scale` coming out. The default scale
 * is 16 px = 1 m, a power of two, so the common conversions are exact in binary floating point.
 */
import type { PhysicsNode } from "@griddle/lang";

/** The settings of one physics world, taken from the artboard's `physics { }` block. */
export interface WorldSettings {
  /** Gravity in px/s². Y points down, like the artboard. */
  gravityX: number;
  gravityY: number;
  /** Pixels per meter. */
  scale: number;
  /** Physics steps per second. The engine's fixed step is 60 Hz; other rates run several steps per tick or skip ticks. */
  rate: number;
  /** Layer names in bit order. `default` is always one of them. At most 16. */
  layers: readonly string[];
  /** Use the cross-platform deterministic Rapier build. */
  deterministic: boolean;
}

/** The most layers a world can have: Rapier collision groups are 16 bits wide. */
export const MAX_LAYERS = 16;

/** The layer every collider is on unless it says otherwise. */
export const DEFAULT_LAYER = "default";

/** Settings of an artboard without a `physics { }` block. */
export const DEFAULT_SETTINGS: Readonly<WorldSettings> = Object.freeze({
  gravityX: 0,
  gravityY: 300,
  scale: 16,
  rate: 60,
  layers: Object.freeze([DEFAULT_LAYER]),
  deterministic: false,
});

/**
 * The layers of a world: the declared names, with `default` added in front when the list omits it.
 * Names past the 16th are dropped (the validator reports them).
 *
 * @example
 * resolveLayers(["player", "enemy"]); // ["default", "player", "enemy"]
 */
export function resolveLayers(declared: readonly string[] | null): string[] {
  const out: string[] = [];
  if (declared === null || !declared.includes(DEFAULT_LAYER)) out.push(DEFAULT_LAYER);
  if (declared !== null) for (const name of declared) if (!out.includes(name)) out.push(name);
  return out.slice(0, MAX_LAYERS);
}

/**
 * The world settings of an artboard. Missing settings take their defaults; `overrides` win over both.
 *
 * @example
 * const settings = physicsSettings(artboard.physics, { deterministic: true });
 */
export function physicsSettings(node: PhysicsNode | null, overrides: Partial<WorldSettings> = {}): WorldSettings {
  const d = DEFAULT_SETTINGS;
  const s: WorldSettings = {
    gravityX: node?.gravity?.x ?? d.gravityX,
    gravityY: node?.gravity?.y ?? d.gravityY,
    scale: node?.scale ?? d.scale,
    rate: node?.rate ?? d.rate,
    layers: resolveLayers(node?.layers ?? null),
    deterministic: node?.deterministic ?? d.deterministic,
  };
  return { ...s, ...overrides, layers: overrides.layers === undefined ? s.layers : resolveLayers(overrides.layers) };
}

/**
 * Writes settings back to a `physics { }` block. Values equal to the defaults are left out, so a
 * world with default settings gives `null`.
 *
 * @example
 * artboard.physics = physicsNode(settings, artboard.physics);
 */
export function physicsNode(s: WorldSettings, previous: PhysicsNode | null = null): PhysicsNode | null {
  const d = DEFAULT_SETTINGS;
  const layers = s.layers.length === 1 && s.layers[0] === DEFAULT_LAYER ? null : s.layers.filter((n, i) => !(n === DEFAULT_LAYER && i === 0));
  const node: PhysicsNode = {
    kind: "physics",
    gravity: s.gravityX === d.gravityX && s.gravityY === d.gravityY ? null : { x: s.gravityX, y: s.gravityY },
    scale: s.scale === d.scale ? null : s.scale,
    rate: s.rate === d.rate ? null : s.rate,
    layers: layers === null || layers.length === 0 ? null : layers,
    deterministic: s.deterministic === d.deterministic ? null : s.deterministic,
    span: previous?.span ?? { line: 1, col: 1, len: 0 },
    comments: previous?.comments ?? [],
    trailingComments: previous?.trailingComments ?? [],
  };
  const empty = node.gravity === null && node.scale === null && node.rate === null && node.layers === null && node.deterministic === null;
  return empty && previous === null ? null : node;
}

/**
 * Bit index of a layer name, or -1 when the world has no such layer.
 *
 * @example
 * layerIndex(["default", "player"], "player"); // 1
 */
export function layerIndex(layers: readonly string[], name: string): number {
  return layers.indexOf(name);
}

/** Pixels to meters. */
export function toMeters(px: number, scale: number): number {
  return px / scale;
}

/** Meters to pixels. */
export function toPixels(m: number, scale: number): number {
  return m * scale;
}
