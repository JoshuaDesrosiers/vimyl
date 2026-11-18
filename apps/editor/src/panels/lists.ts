/**
 * The data behind the Scripts, Animations and Assets sections: plain lists computed from the AST and the registry.
 */
import type { FileNode, SceneNode, SchemaRegistry } from "@griddle/lang";
import { normalizeScriptPath } from "@griddle/lang";
import { walk } from "../model/tree";

/** A script of the project and how much it is used. */
export interface ScriptRow {
  /** Path as written in the `script "..."` line, e.g. `./scripts/Spawner.ts`. */
  path: string;
  /** Key in the project's script map, e.g. `scripts/Spawner.ts`. */
  file: string;
  /** Component classes the script defines. */
  components: string[];
  /** How many nodes and prefabs use them. */
  used: number;
  /** True when the `.grd` declares the script but the project has no such file. */
  missing: boolean;
}

/** How many times each component type is used by the nodes and prefabs of the file. */
export function componentUsage(file: FileNode): Map<string, number> {
  const out = new Map<string, number>();
  const add = (t: string): void => void out.set(t, (out.get(t) ?? 0) + 1);
  for (const d of file.decls) {
    if (d.kind === "artboard") walk(d.nodes, (n: SceneNode) => n.components.forEach((c) => add(c.type)));
    else if (d.kind === "prefab") {
      d.components.forEach((c) => add(c.type));
      walk(d.children, (n: SceneNode) => n.components.forEach((c) => add(c.type)));
    }
  }
  return out;
}

/**
 * The scripts the file declares, with the components each defines and how often they are used ("used 3x").
 *
 * @example
 * scriptRows(file, registry, new Set(["scripts/Spawner.ts"]));
 */
export function scriptRows(file: FileNode, registry: SchemaRegistry, existing: ReadonlySet<string>): ScriptRow[] {
  const usage = componentUsage(file);
  const rows: ScriptRow[] = [];
  for (const d of file.decls) {
    if (d.kind !== "script") continue;
    const norm = normalizeScriptPath(d.path);
    const components = [...registry.values()].filter((s) => typeof s.source === "object" && normalizeScriptPath(s.source.script) === norm).map((s) => s.type);
    rows.push({ path: d.path, file: norm, components, used: components.reduce((n, c) => n + (usage.get(c) ?? 0), 0), missing: !existing.has(norm) });
  }
  return rows;
}

/** A timeline or machine of the file. */
export interface AnimRow {
  kind: "timeline" | "machine";
  name: string;
  /** `16f @ 8 fps loop` for a timeline, `3 states` for a machine. */
  detail: string;
}

/** The timelines and machines, in file order. */
export function animRows(file: FileNode): AnimRow[] {
  const rows: AnimRow[] = [];
  for (const d of file.decls) {
    if (d.kind === "timeline") rows.push({ kind: "timeline", name: d.name, detail: `${d.frames}f @ ${d.fps} fps${d.loop ? " loop" : ""}` });
    else if (d.kind === "machine") rows.push({ kind: "machine", name: d.name, detail: `${d.states.length} ${d.states.length === 1 ? "state" : "states"}` });
  }
  return rows;
}

/** One entry of the Assets section. */
export interface AssetRow {
  kind: "artboard" | "prefab" | "palette" | "sprite" | "nineslice" | "image" | "font";
  name: string;
  detail: string;
}

/** Order of the Assets section: artboards first, then prefabs, then palettes, sprites, nine-slice rules, declared fonts, imported images and font files. */
export function assetRows(file: FileNode, imported: Iterable<string>): AssetRow[] {
  const rows: AssetRow[] = [];
  for (const d of file.decls) if (d.kind === "artboard") rows.push({ kind: "artboard", name: d.name, detail: `${d.width}x${d.height}` });
  for (const d of file.decls) if (d.kind === "prefab") rows.push({ kind: "prefab", name: d.name, detail: `${d.components.length} components` });
  for (const d of file.decls) if (d.kind === "palette") rows.push({ kind: "palette", name: d.name, detail: `${d.entries.length} colors` });
  for (const d of file.decls) if (d.kind === "sprite") rows.push({ kind: "sprite", name: d.name, detail: `${d.width}x${d.height}${d.frames.length > 1 ? `, ${d.frames.length} frames` : ""}` });
  for (const d of file.decls) if (d.kind === "nineslice") rows.push({ kind: "nineslice", name: d.sprite, detail: `${d.top} ${d.right} ${d.bottom} ${d.left}` });
  for (const d of file.decls) if (d.kind === "font") rows.push({ kind: "font", name: d.name, detail: `${d.width}x${d.height}, ${d.glyphs.length} glyphs` });
  for (const path of imported) {
    const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    rows.push({ kind: ["ttf", "woff", "woff2"].includes(ext) ? "font" : "image", name: path, detail: ext });
  }
  return rows;
}
