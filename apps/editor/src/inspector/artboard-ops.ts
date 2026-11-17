/**
 * The artboard settings and the physics world settings of the inspector, as operations on the artboard declaration.
 */
import type { ArtboardNode, FileNode, PhysicsNode } from "@griddle/lang";
import { physicsOf, type Op } from "../model/ops";

/** What a missing `physics { }` setting means (spec `physics-rapier`). */
export const PHYSICS_DEFAULTS = { gravityX: 0, gravityY: 300, scale: 16, rate: 60, layers: ["default"] as readonly string[], deterministic: false } as const;

/** The artboard `name` and its index in the file. */
export function artboardOf(file: FileNode, name: string | null): { board: ArtboardNode; index: number } | null {
  for (let i = 0; i < file.decls.length; i++) {
    const d = file.decls[i]!;
    if (d.kind === "artboard" && (name === null || d.name === name)) return { board: d, index: i };
  }
  return null;
}

/** The artboard settings the inspector edits. */
export interface ArtboardPatch {
  width?: number;
  height?: number;
  /** A palette character, or `null` for none. */
  bg?: string | null;
  label?: string | null;
}

/** The operation that changes artboard settings. Sizes are whole pixels of at least 1. `null` when nothing changes. */
export function planArtboard(file: FileNode, name: string, patch: ArtboardPatch): Op | null {
  const a = artboardOf(file, name);
  if (a === null) return null;
  const next: ArtboardNode = { ...a.board };
  if (patch.width !== undefined) next.width = Math.max(1, Math.round(patch.width));
  if (patch.height !== undefined) next.height = Math.max(1, Math.round(patch.height));
  if (patch.bg !== undefined) next.bg = patch.bg === "" ? null : patch.bg;
  if (patch.label !== undefined) next.label = patch.label === null || patch.label === "" ? null : patch.label;
  if (next.width === a.board.width && next.height === a.board.height && next.bg === a.board.bg && next.label === a.board.label) return null;
  return { t: "replaceDecl", index: a.index, decl: next };
}

/** The physics settings the inspector edits (any may be `null`: use the default). */
export interface PhysicsPatch {
  gravity?: { x: number; y: number } | null;
  scale?: number | null;
  rate?: number | null;
  layers?: string[] | null;
  deterministic?: boolean | null;
}

/**
 * The operation that changes physics world settings. A setting equal to its default is stored as missing, and a block with
 * nothing in it is removed, so the file only says what differs.
 */
export function planPhysics(file: FileNode, name: string, patch: PhysicsPatch): Op | null {
  const a = artboardOf(file, name);
  if (a === null) return null;
  const cur = physicsOf(a.board);
  const next: PhysicsNode = { ...cur };
  const eq = (x: readonly string[], y: readonly string[]): boolean => x.length === y.length && x.every((v, i) => v === y[i]);
  if (patch.gravity !== undefined) next.gravity = patch.gravity === null || (patch.gravity.x === PHYSICS_DEFAULTS.gravityX && patch.gravity.y === PHYSICS_DEFAULTS.gravityY) ? null : patch.gravity;
  if (patch.scale !== undefined) next.scale = patch.scale === null || patch.scale === PHYSICS_DEFAULTS.scale ? null : Math.max(1, patch.scale);
  if (patch.rate !== undefined) next.rate = patch.rate === null || patch.rate === PHYSICS_DEFAULTS.rate ? null : Math.max(1, Math.round(patch.rate));
  if (patch.layers !== undefined) next.layers = patch.layers === null || eq(patch.layers, PHYSICS_DEFAULTS.layers) ? null : patch.layers;
  if (patch.deterministic !== undefined) next.deterministic = patch.deterministic === null || patch.deterministic === PHYSICS_DEFAULTS.deterministic ? null : patch.deterministic;
  const empty = next.gravity === null && next.scale === null && next.rate === null && next.layers === null && next.deterministic === null;
  const physics = empty ? null : next;
  if (JSON.stringify(physics === null ? null : { ...physics, span: 0 }) === JSON.stringify(a.board.physics === null ? null : { ...a.board.physics, span: 0 })) return null;
  return { t: "replaceDecl", index: a.index, decl: { ...a.board, physics } };
}

/** The effective physics settings of an artboard (missing settings take the defaults). */
export function effectivePhysics(board: ArtboardNode): { gravityX: number; gravityY: number; scale: number; rate: number; layers: readonly string[]; deterministic: boolean } {
  const p = board.physics;
  return {
    gravityX: p?.gravity?.x ?? PHYSICS_DEFAULTS.gravityX,
    gravityY: p?.gravity?.y ?? PHYSICS_DEFAULTS.gravityY,
    scale: p?.scale ?? PHYSICS_DEFAULTS.scale,
    rate: p?.rate ?? PHYSICS_DEFAULTS.rate,
    layers: p?.layers ?? PHYSICS_DEFAULTS.layers,
    deterministic: p?.deterministic ?? PHYSICS_DEFAULTS.deterministic,
  };
}
