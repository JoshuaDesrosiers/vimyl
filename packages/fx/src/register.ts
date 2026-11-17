/**
 * Registering the fx components with a component registry.
 *
 * A game that ships with a `RuntimeRegistry` uses `registerFx`: the schemas come from `@griddle/lang`'s
 * `BUILTIN_SCHEMAS` (a test checks they equal what `@field` extraction finds). The editor and tests, which use
 * `ComponentRegistry`, can instead `registerModule(fxComponents)`.
 */
import { BUILTIN_SCHEMAS, type ComponentSchema } from "@griddle/lang";
import type { RuntimeRegistry } from "@griddle/core";
import { Camera } from "./camera";
import { CameraFollow } from "./camera-follow";
import { CameraShake } from "./camera-shake";
import { DamageTrail } from "./damage-trail";
import { DitherVignette } from "./dither-vignette";
import { HitFlash } from "./hit-flash";
import { Lifetime } from "./lifetime";
import { Outline } from "./outline";
import { PaletteLock } from "./palette-lock";
import { ParticleBurst } from "./particle-burst";
import { Scanlines } from "./scanlines";
import { SineMotion } from "./sine-motion";

/** Every component class of this package, by `.grd` type name. */
export const fxComponents = {
  HitFlash,
  ParticleBurst,
  DamageTrail,
  Lifetime,
  SineMotion,
  Camera,
  CameraFollow,
  CameraShake,
  Scanlines,
  DitherVignette,
  PaletteLock,
  Outline,
};

/** The `.grd` type names of the fx components. */
export const FX_COMPONENTS = Object.keys(fxComponents) as (keyof typeof fxComponents)[];

/**
 * Registers every fx component, each with its schema from `schemas` (the built-ins by default).
 *
 * @example
 * const registry = new RuntimeRegistry();
 * registerFx(registry);
 */
export function registerFx(registry: RuntimeRegistry, schemas: Iterable<ComponentSchema> = BUILTIN_SCHEMAS): void {
  const byType = new Map<string, ComponentSchema>();
  for (const s of schemas) byType.set(s.type, s);
  for (const [name, ctor] of Object.entries(fxComponents)) {
    const schema = byType.get(name);
    if (schema === undefined) throw new Error(`no schema for fx component ${name}`);
    registry.register(name, ctor, schema);
  }
}

