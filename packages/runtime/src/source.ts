/**
 * Compiling `.grd` source into a {@link GriddleBundle}. This is the development path and the exporter's first step: it
 * parses, validates (with the schemas of the scripts you hand it), builds the render assets and works out what each
 * artboard needs. A shipped game loads the finished bundle and never imports this module, so the lexer, parser and
 * validator are not part of what the player downloads (`load()` reaches this file with a dynamic `import()`).
 */
import { ComponentRegistry } from "@griddle/core";
import {
  BUILTIN_SCHEMAS,
  createRegistry,
  hasErrors,
  normalizeScriptPath,
  parse,
  validate,
  type ArtboardNode,
  type ComponentNode,
  type ComponentSchema,
  type DeclNode,
  type Diagnostic,
  type FileNode,
  type PrefabNode,
  type SceneNode,
} from "@griddle/lang";
import { buildAssetsData } from "@griddle/render";
import { BUNDLE_VERSION, zeroSpans, type ArtboardInfo, type GriddleBundle } from "./bundle";

/** Script modules by the specifier written in `script "..."`. Each module exports the component classes. */
export type ScriptModules = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** Options of {@link compileSource}. */
export interface SourceOptions {
  /**
   * The script modules the file declares. Their `@field` metadata becomes the schemas the validator checks the file against
   * and the bundle carries. A module that is missing leaves its components unknown (a warning), not an error.
   */
  scripts?: ScriptModules;
}

/** What {@link compileSource} returns. Warnings come with `ok: true`. */
export type CompileResult = { ok: true; bundle: GriddleBundle; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[] };

/** The decl kinds the scene needs at run time. Palettes, sprites and nine-slice rules live in the render assets. */
const RUNTIME_DECLS: ReadonlySet<DeclNode["kind"]> = new Set(["artboard", "viewmodel", "prefab", "timeline", "machine"]);

const FX_CATEGORIES: ReadonlySet<string> = new Set(["Effects", "Behaviour", "Camera", "Post-processing"]);

function collectTypes(nodes: readonly SceneNode[], out: Set<string>): void {
  for (const n of nodes) {
    for (const c of n.components) out.add(c.type);
    collectTypes(n.children, out);
  }
}

function typesOf(components: readonly ComponentNode[], out: Set<string>): void {
  for (const c of components) out.add(c.type);
}

/** Every component type the artboard and the prefabs of the file use. Prefabs count: a script can spawn them. */
function usedTypes(file: FileNode, board: ArtboardNode): Set<string> {
  const types = new Set<string>();
  collectTypes(board.nodes, types);
  for (const d of file.decls) {
    if (d.kind === "prefab") {
      const p: PrefabNode = d;
      typesOf(p.components, types);
      collectTypes(p.children, types);
    }
  }
  return types;
}

/**
 * Compiles a parsed file. Used by `compileSource` and by tools that already hold the AST (the editor's export).
 *
 * @example
 * const { file } = parse(text);
 * const r = compileFile(file, {});
 */
export function compileFile(file: FileNode, options: SourceOptions = {}, earlier: readonly Diagnostic[] = []): CompileResult {
  const diagnostics: Diagnostic[] = [...earlier];

  // Script schemas come from the classes themselves.
  const scriptRegistry = new ComponentRegistry();
  const modules = options.scripts ?? {};
  const scripts: string[] = [];
  for (const d of file.decls) {
    if (d.kind !== "script") continue;
    scripts.push(d.path);
    const mod = modules[d.path] ?? modules[normalizeScriptPath(d.path)];
    if (mod === undefined) {
      diagnostics.push({ severity: "warning", code: "runtime/script-missing", message: `script "${d.path}" was not given to the compiler, so its components are unknown`, span: d.span, hint: "pass it in the `scripts` option" });
      continue;
    }
    for (const p of scriptRegistry.registerModule(mod, { source: { script: d.path } })) diagnostics.push(p);
  }
  const schemas = createRegistry(BUILTIN_SCHEMAS, scriptRegistry.schemas());

  diagnostics.push(...validate(file, schemas));
  const assets = buildAssetsData(file);
  diagnostics.push(...assets.diagnostics);
  if (hasErrors(diagnostics)) return { ok: false, diagnostics };

  const boards = file.decls.filter((d): d is ArtboardNode => d.kind === "artboard");
  if (boards.length === 0) {
    diagnostics.push({ severity: "error", code: "runtime/no-artboard", message: "the file has no artboard, so there is nothing to show", span: { line: 1, col: 1, len: 0 }, hint: "add `artboard Hud 96x64 { ... }`" });
    return { ok: false, diagnostics };
  }

  const used = new Set<string>();
  const infos: ArtboardInfo[] = boards.map((b) => {
    const types = usedTypes(file, b);
    for (const t of types) used.add(t);
    const fx: string[] = [];
    let physics = false;
    let a11y = false;
    for (const t of types) {
      const category = schemas.get(t)?.source === "builtin" ? schemas.get(t)!.category : "";
      if (category === "Physics") physics = true;
      else if (category === "Accessibility") a11y = true;
      else if (FX_CATEGORIES.has(category)) fx.push(t);
    }
    return { name: b.name, width: b.width, height: b.height, label: b.label, uses: { physics, deterministic: physics && b.physics?.deterministic === true, fx: fx.sort(), a11y } };
  });

  const bundleSchemas: ComponentSchema[] = [];
  for (const t of [...used].sort()) {
    const s = schemas.get(t);
    if (s !== undefined) bundleSchemas.push(s);
  }

  const runtimeFile: FileNode = { ...file, decls: file.decls.filter((d) => RUNTIME_DECLS.has(d.kind)) };
  const bundle: GriddleBundle = {
    v: BUNDLE_VERSION,
    file: zeroSpans(runtimeFile),
    assets: assets.data,
    schemas: bundleSchemas,
    scripts,
    artboards: infos,
  };
  return { ok: true, bundle, diagnostics };
}

/**
 * Parses, validates and compiles `.grd` text.
 *
 * @example
 * const r = compileSource(text, { scripts: { "./scripts/Pickup.ts": await import("./scripts/Pickup") } });
 * if (r.ok) await writeFile("hud.grdb", encodeBundle(r.bundle));
 */
export function compileSource(source: string, options: SourceOptions = {}): CompileResult {
  const { file, diagnostics } = parse(source);
  if (hasErrors(diagnostics)) return { ok: false, diagnostics };
  return compileFile(file, options, diagnostics);
}
