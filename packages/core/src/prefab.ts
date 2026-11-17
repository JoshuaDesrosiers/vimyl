/**
 * Prefabs: reusable node templates with a per-prefab object pool.
 *
 * `spawn` builds the template once, then reuses destroyed instances. A reused instance has
 * its node values and every component field reset to the template, `awake` and `start` run
 * again, and nothing is allocated. Private state a script keeps outside `@field`s is not
 * reset, so scripts that run on pooled prefabs should initialize it in `awake`, `start` or `onEnable`.
 */
import type { FieldSchema, PrefabNode } from "@griddle/lang";
import { ZERO_SPAN } from "@griddle/lang";
import { removeItem } from "./arrays";
import { addComponentFromAst, buildNode, resetSubtree } from "./build";
import type { Component } from "./component";
import type { NodeOwner, SceneNode } from "./node";
import type { Scene } from "./scene";
import type { Prefab, SpawnOptions } from "./types";
import { isRefType, valueFromLive } from "./values";

const RESERVED = new Set(["parent", "x", "y"]);

/**
 * A prefab declared in the scene.
 *
 * @example
 * const gem = scene.prefabs.get("Gem")!;
 * const node = gem.spawn({ parent: scene.find("entities")!, x: 20, y: -6 });
 */
export class PrefabImpl implements Prefab, NodeOwner {
  /** Destroyed instances waiting for reuse. */
  readonly pool: SceneNode[] = [];

  constructor(
    readonly scene: Scene,
    readonly name: string,
    private readonly ast: PrefabNode,
  ) {}

  private build(): SceneNode {
    const scene = this.scene;
    const root = scene.createNode("sprite", this.name, scene.root);
    root.built = false;
    scene.setNodeActive(root, false);
    root.sprite = this.ast.sprite;
    root.owner = this;
    root.template = root.snapshot();
    for (const comp of this.ast.components) addComponentFromAst(scene, root, comp);
    for (const child of this.ast.children) buildNode(scene, child, root, false);
    return root;
  }

  spawn(options?: SpawnOptions): SceneNode {
    const scene = this.scene;
    let node = this.pool.pop();
    if (node === undefined) node = this.build();
    else node.pooled = false;
    resetSubtree(node);
    scene.attach(node, options?.parent ?? scene.root);
    if (options !== undefined) {
      if (options.x !== undefined) node.x = options.x;
      if (options.y !== undefined) node.y = options.y;
      for (const key in options) if (!RESERVED.has(key)) this.override(node, key, options[key]);
    }
    scene.awakeSubtree(node);
    scene.setNodeActive(node, true);
    return node;
  }

  /** Applies one field override to the root's components. `Type.field` targets one type, a bare `field` targets all that have it. */
  private override(node: SceneNode, key: string, value: unknown): void {
    const dot = key.indexOf(".");
    const type = dot < 0 ? null : key.slice(0, dot);
    const fieldKey = dot < 0 ? key : key.slice(dot + 1);
    let applied = false;
    const comps = node.components;
    for (let i = 0; i < comps.length; i++) {
      const c = comps[i]!;
      if (type !== null && c.__info.name !== type) continue;
      const fs = c.__info.schema.fields.find((f) => f.key === fieldKey);
      if (fs === undefined) continue;
      applied = true;
      this.assign(c, fieldKey, fs, value);
    }
    if (!applied) {
      this.scene.report({
        severity: "warning",
        code: "core/unknown-field",
        message: `spawning \`${this.name}\`: no component has a field \`${key}\``,
        span: ZERO_SPAN,
        hint: `use "Type.field" or the name of a field on the prefab's components`,
        nodeId: node.id,
      });
    }
  }

  private assign(c: Component, key: string, fs: FieldSchema, value: unknown): void {
    // A field takes the value when it can be written back as a literal of the field's type.
    // Reference fields also take a name, which resolves at awake, or null.
    if (value === null || (isRefType(fs.type) && typeof value === "string") || valueFromLive(value, fs, undefined) !== null) {
      (c as unknown as Record<string, unknown>)[key] = value;
      return;
    }
    this.scene.report({
      severity: "warning",
      code: "core/field-coerce",
      message: `spawning \`${this.name}\`: \`${c.__info.name}.${key}\` is a ${fs.type} and cannot take that value; it keeps the template value`,
      span: ZERO_SPAN,
      component: c.__info.name,
    });
  }
  release(node: SceneNode): boolean {
    if (node.parent !== null) {
      removeItem(node.parent.children, node);
      node.parent = null;
    }
    node.pooled = true;
    this.pool.push(node);
    return true;
  }
}
