/**
 * TEST-ONLY helpers shared by the physics tests and benchmarks.
 */
import { ComponentRegistry, type Component, type ComponentClass, type Scene } from "@griddle/core";
import { formatDiagnostic, parse, type FileNode } from "@griddle/lang";
import { loadSceneWithPhysics, type PhysicsLoadOptions, type PhysicsLoadResult } from "./load";
import { physicsComponents } from "./register";

/** A registry with the physics components and any extra component modules. */
export function physicsRegistry(...modules: Record<string, unknown>[]): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerModule(physicsComponents, { source: "builtin" });
  for (const m of modules) registry.registerModule(m);
  return registry;
}

/** Parses `.grd` text (failing on syntax errors) and loads it with physics. */
export async function loadPhysics(
  source: string,
  options: Partial<PhysicsLoadOptions> = {},
  ...modules: Record<string, unknown>[]
): Promise<PhysicsLoadResult & { file: FileNode }> {
  const { file, diagnostics } = parse(source);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) throw new Error(errors.map(formatDiagnostic).join("\n"));
  const result = await loadSceneWithPhysics(file, { registry: options.registry ?? physicsRegistry(...modules), ...options });
  return { ...result, file };
}

/** Advances a scene by `frames` fixed frames of 1/60 s. */
export function run(scene: Scene, frames: number): void {
  for (let i = 0; i < frames; i++) scene.advance(1 / 60);
}

/** The component of type `ctor` on the node with the given id. */
export function comp<T extends Component>(scene: Scene, id: string, ctor: ComponentClass<T>): T {
  const c = scene.find(id)?.get(ctor);
  if (c === undefined || c === null) throw new Error(`no ${ctor.name} on ${id}`);
  return c;
}

/** A `.grd` source with one artboard holding `body`, the given `physics { }` block text and no sprites. */
export function arena(body: string, physics = "", size = "96x64"): string {
  return `griddle 1\nartboard A ${size} {\n  ${physics}\n${body}\n}\n`;
}

/** A floor spanning the artboard bottom: top edge at y = 54. */
export const FLOOR = `  rect floor at 0,54 size 96x10 fill=s {
    RigidBody { body: fixed }
    BoxCollider { width: 96  height: 10 }
  }`;
