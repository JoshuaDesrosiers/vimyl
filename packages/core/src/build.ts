/**
 * Builds scene nodes, components and bindings from `.grd` AST nodes.
 *
 * Building creates everything but does not awaken it: callers run `scene.awakeSubtree`
 * once the whole tree exists, so reference fields can point at nodes created later.
 */
import type { ComponentNode, Expr, PathExprNode, SceneNode as AstSceneNode } from "@griddle/lang";
import { createBinding } from "./binding";
import type { Component, ExtraField } from "./component";
import { compileExpr, type PathDep, type PathResolver } from "./expr";
import { NF, type SceneNode } from "./node";
import { propAccessor } from "./props";
import type { Scene } from "./scene";
import { deserializeComponent } from "./serialize";
import type { CoreDiagnostic } from "./types";
import { assignLive } from "./values";

/** Resolves `ViewModel.prop` paths against the scene's view models, reporting unknown ones. */
export function scenePathResolver(scene: Scene, node: SceneNode): PathResolver {
  return {
    resolve(path: PathExprNode): PathDep | null {
      const [vmName, prop] = path.segments;
      const vm = vmName === undefined ? undefined : scene.viewModels.get(vmName);
      const index = vm === undefined || prop === undefined ? -1 : vm.indexOf(prop);
      if (vm === undefined || index < 0) {
        scene.report({
          severity: "warning",
          code: vm === undefined ? "core/unknown-viewmodel" : "core/unknown-path",
          message: `binding on \`${node.id}\` reads \`${path.segments.join(".")}\`, which does not exist`,
          span: path.span,
          nodeId: node.id,
        });
        return null;
      }
      return { vm, index };
    },
  };
}

/** Compiles a binding expression and attaches it to the node's `text` (text nodes) or `value` (progress nodes). */
export function addBinding(scene: Scene, node: SceneNode, expr: Expr): void {
  const prop = propAccessor(node.type === "progress" ? "value" : "text")!;
  const deps: PathDep[] = [];
  const evaluate = compileExpr(expr, scenePathResolver(scene, node), deps);
  const binding = createBinding(node, prop, evaluate, deps);
  scene.bindings.push(binding);
  (node.bound ??= []).push(binding);
}

/**
 * Creates a component on `node` from a `.grd` component block and fills its fields.
 * Returns `null` (and reports a diagnostic) for an unknown or duplicate component.
 *
 * @example
 * addComponentFromAst(scene, node, block);
 */
export function addComponentFromAst(scene: Scene, node: SceneNode, block: ComponentNode): Component | null {
  const info = scene.registry.get(block.type);
  if (info === undefined) {
    scene.report({
      severity: "warning",
      code: "core/unknown-component",
      message: `component \`${block.type}\` on \`${node.id}\` is not registered, so it does nothing`,
      span: block.span,
      hint: "declare the script that exports it, or register the built-in package",
      component: block.type,
      nodeId: node.id,
    });
    return null;
  }
  if (info.unique && node.components.some((c) => c.__info === info)) {
    scene.report({
      severity: "error",
      code: "core/duplicate-component",
      message: `\`${info.name}\` is unique and \`${node.id}\` already has one`,
      span: block.span,
      component: info.name,
      nodeId: node.id,
    });
    return null;
  }
  const problems: CoreDiagnostic[] = [];
  const des = deserializeComponent(info.schema, block, problems);
  for (const p of problems) scene.report({ ...p, nodeId: node.id });
  const c = scene.makeComponent(node, info);
  const rec = c as unknown as Record<string, unknown>;
  const fields = info.schema.fields;
  for (let i = 0; i < fields.length; i++) assignLive(rec, fields[i]!, des.values[i]!);
  c.__enabled = des.enabled;
  c.__extra = des.extra;
  c.__template = { values: des.values, enabled: des.enabled, extra: des.extra };
  return c;
}

function applyProps(node: SceneNode, ast: AstSceneNode): void {
  const p = ast.props;
  if (p.at?.t === "vec") {
    node.x = p.at.x;
    node.y = p.at.y;
  }
  if (p.size?.t === "ident" && p.size.v === "fit") {
    node.fit = true;
    if (p.pad?.t === "vec") {
      node.padX = p.pad.x;
      node.padY = p.pad.y;
    }
  }
  if (p.size?.t === "vec") {
    node.width = p.size.x;
    node.height = p.size.y;
  }
  if (p.fill?.t === "ident") node.fill = p.fill.v;
  if (p.color?.t === "ident") node.color = p.color.v;
  if (p.align?.t === "ident") node.align = p.align.v;
  if (p.font?.t === "ident") node.font = p.font.v;
  if (p.size?.t === "num") node.fontSize = p.size.v;
  if (p.sprite?.t === "ident") node.sprite = p.sprite.v;
  if (p.text?.t === "str") node.text = p.text.v;
  if (p.frame?.t === "num") node.frame = p.frame.v;
  if (p.clip?.t === "bool") node.clip = p.clip.v;
  if (p.opacity?.t === "num") node.opacity = p.opacity.v;
  if (p.blend?.t === "ident") node.blend = p.blend.v;
  if (ast.nodeType === "progress") node.value = 1;
}

/**
 * Creates a node, its components, its bindings and its children from the AST.
 *
 * @example
 * const node = buildNode(scene, astNode, scene.root, true);
 */
export function buildNode(scene: Scene, ast: AstSceneNode, parent: SceneNode, registerIds: boolean): SceneNode {
  const node = scene.createNode(ast.nodeType, ast.id, parent);
  node.built = false;
  applyProps(node, ast);
  if (registerIds) scene.ids.set(ast.id, node);
  node.template = node.snapshot();
  for (const comp of ast.components) addComponentFromAst(scene, node, comp);
  for (const child of ast.children) buildNode(scene, child, node, registerIds);
  if (ast.bind !== null) addBinding(scene, node, ast.bind);
  return node;
}

/** Resets a node, its components and its descendants to their template values for reuse from a pool. */
export function resetSubtree(node: SceneNode): void {
  if (node.template !== null) node.restore(node.template);
  const f = node.scene.flags;
  f[node.slot] = f[node.slot]! & ~NF.destroying;
  const comps = node.components;
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i]!;
    const t = c.__template;
    if (t !== null) {
      const fields = c.__info.schema.fields;
      const rec = c as unknown as Record<string, unknown>;
      for (let k = 0; k < fields.length; k++) assignLive(rec, fields[k]!, t.values[k]!);
      c.__enabled = t.enabled;
      c.__extra = t.extra as ExtraField[];
    }
    c.__started = false;
    c.__queued = false;
    c.__live = false;
    c.__run = false;
    c.__unresolved = null;
    c.__failing = false;
  }
  if (node.bound !== null) for (let i = 0; i < node.bound.length; i++) node.bound[i]!.dirty = true;
  const kids = node.children;
  for (let i = 0; i < kids.length; i++) resetSubtree(kids[i]!);
}
