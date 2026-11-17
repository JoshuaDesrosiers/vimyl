/**
 * Does a scene need physics? Which artboard settings does it ask for?
 *
 * The runtime asks before it loads anything: a file without physics components never triggers the
 * download of Rapier. These helpers read the parsed `.grd` file, so they cost nothing at play time.
 */
import type { ArtboardNode, ComponentNode, FileNode, PrefabNode, SceneNode } from "@griddle/lang";
import { physicsSettings, type WorldSettings } from "./settings";

/** Type names of the components of this package. A scene that uses any of them needs Rapier. */
export const PHYSICS_COMPONENTS: readonly string[] = [
  "RigidBody",
  "BoxCollider",
  "CircleCollider",
  "CapsuleCollider",
  "FixedJoint",
  "RevoluteJoint",
  "PrismaticJoint",
  "RopeJoint",
  "KinematicMover",
];

function anyPhysics(components: readonly ComponentNode[]): boolean {
  for (const c of components) if (PHYSICS_COMPONENTS.includes(c.type)) return true;
  return false;
}

function treeUses(nodes: readonly SceneNode[]): boolean {
  for (const n of nodes) if (anyPhysics(n.components) || treeUses(n.children)) return true;
  return false;
}

/** The artboard `name`, or the first one. */
function pickArtboard(file: FileNode, name?: string): ArtboardNode | undefined {
  for (const d of file.decls) if (d.kind === "artboard" && (name === undefined || d.name === name)) return d;
  return undefined;
}

/**
 * True when the artboard (the first one by default) or any prefab of the file has a physics component.
 * Prefabs count even when nothing in the artboard spawns them yet, because a script can.
 *
 * @example
 * if (usesPhysics(file)) await ensurePhysics();
 */
export function usesPhysics(file: FileNode, artboard?: string): boolean {
  const board = pickArtboard(file, artboard);
  if (board !== undefined && treeUses(board.nodes)) return true;
  for (const d of file.decls) {
    if (d.kind === "prefab") {
      const p: PrefabNode = d;
      if (anyPhysics(p.components) || treeUses(p.children)) return true;
    }
  }
  return false;
}

/**
 * The world settings an artboard asks for (defaults where its `physics { }` block says nothing).
 *
 * @example
 * const settings = physicsSettingsOf(file, "Hud");
 */
export function physicsSettingsOf(file: FileNode, artboard?: string, overrides: Partial<WorldSettings> = {}): WorldSettings {
  return physicsSettings(pickArtboard(file, artboard)?.physics ?? null, overrides);
}
