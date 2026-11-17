/**
 * Creating a script component: the template, the name rules, and the declaration that registers the script in the `.grd`.
 */
import { ZERO_SPAN, type FileNode, type ScriptNode } from "@griddle/lang";
import type { Op } from "./ops";

/** Component class names are PascalCase identifiers. */
export function validateComponentName(name: string, taken: ReadonlySet<string>): string | null {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) return "use PascalCase: start with a capital letter, letters and digits only";
  if (taken.has(name)) return `\`${name}\` is already a component`;
  return null;
}

/** The path of the script file of a component. */
export function scriptPath(name: string): string {
  return `scripts/${name}.ts`;
}

/** The source of a new script component. */
export function scriptTemplate(name: string): string {
  return `import { Component, field } from "@griddle/engine";

/** Describe what ${name} does. Its @field values are saved in the .grd file and shown in the inspector. */
export class ${name} extends Component {
  @field({ min: 0, max: 100 }) speed = 10;

  update(dt: number) {
    // Runs every frame while the scene plays. \`dt\` is the step in seconds.
  }
}
`;
}

/** The `script "..."` declaration for a component, in the form the files use (`./scripts/Name.ts`). */
export function scriptDecl(name: string): ScriptNode {
  return { kind: "script", path: `./${scriptPath(name)}`, span: ZERO_SPAN, comments: [] };
}

/**
 * The operation that registers the script in the file: a `script` declaration after the last existing one (or after the
 * header palettes and view models). `null` when the file already declares it.
 */
export function planScriptDecl(file: FileNode, name: string): Op | null {
  const path = `./${scriptPath(name)}`;
  if (file.decls.some((d) => d.kind === "script" && d.path.replace(/^\.\//, "") === path.replace(/^\.\//, ""))) return null;
  let at = -1;
  for (let i = 0; i < file.decls.length; i++) {
    const k = file.decls[i]!.kind;
    if (k === "script") at = i + 1;
  }
  if (at < 0) {
    // After sprites, nine-slice rules and view models, before the first artboard or prefab.
    at = file.decls.findIndex((d) => d.kind === "artboard" || d.kind === "prefab");
    if (at < 0) at = file.decls.length;
  }
  return { t: "insertDecl", index: at, decl: scriptDecl(name) };
}
